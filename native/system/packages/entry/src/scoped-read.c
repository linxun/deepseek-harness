/* Asynchronous macOS arm64 reads from descriptors opened without symlinks. */
#include <node_api.h>
#include <errno.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#if defined(__APPLE__) && defined(__aarch64__)
#include <dirent.h>
#include <fcntl.h>
#include <stdio.h>
#include <sys/stat.h>
#include <unistd.h>

typedef enum { META, LIST, READ, FILE_META, OPEN_DIRECTORY } operation;

typedef struct { int fd; } directory_handle;

static const napi_type_tag directory_handle_tag = { UINT64_C(0xac64b82f7f2949a1), UINT64_C(0x9e1d30d7423343f3) };

static directory_handle *unwrap_handle(napi_env env, napi_value value) {
  bool tagged = false;
  void *data = NULL;
  if (napi_check_object_type_tag(env, value, &directory_handle_tag, &tagged) != napi_ok || !tagged ||
      napi_unwrap(env, value, &data) != napi_ok) return NULL;
  return data;
}

static void close_handle(directory_handle *handle) {
  if (handle->fd >= 0) close(handle->fd);
  handle->fd = -1;
}

static void finalize_handle(napi_env env, void *data, void *hint) {
  (void)env;
  (void)hint;
  directory_handle *handle = data;
  close_handle(handle);
  free(handle);
}

typedef struct {
  napi_env env;
  napi_async_work work;
  napi_async_cleanup_hook_handle cleanup;
  napi_deferred deferred;
  char *path;
  int base_fd;
  int opened_fd;
  operation op;
  uint32_t limit;
  uint32_t count;
  size_t length;
  char *contents;
  char **entries;
  char version[256];
  char identity[64];
  int error;
  bool truncated;
  bool closing;
} read_request;

static void release_read(read_request *request) {
  for (uint32_t i = 0; i < request->count; i++) free(request->entries[i]);
  free(request->entries);
  free(request->contents);
  free(request->path);
  if (request->base_fd >= 0) close(request->base_fd);
  if (request->opened_fd >= 0) close(request->opened_fd);
  if (request->work != NULL) (void)napi_delete_async_work(request->env, request->work);
  if (request->cleanup != NULL) (void)napi_remove_async_cleanup_hook(request->cleanup);
  free(request);
}

static void stat_version(const struct stat *info, char *out, size_t size) {
  snprintf(out, size, "%llu:%llu:%lld:%lld:%ld:%lld:%ld",
    (unsigned long long)info->st_dev, (unsigned long long)info->st_ino,
    (long long)info->st_size,
    (long long)info->st_mtimespec.tv_sec, info->st_mtimespec.tv_nsec,
    (long long)info->st_ctimespec.tv_sec, info->st_ctimespec.tv_nsec);
}

static void read_file(read_request *request, int fd, const struct stat *before) {
  if (before->st_size < 0 || (uint64_t)before->st_size > request->limit) {
    request->error = EFBIG;
    return;
  }
  const size_t capacity = (size_t)before->st_size + 1;
  request->contents = malloc(capacity);
  if (request->contents == NULL) {
    request->error = ENOMEM;
    return;
  }
  while (request->length < capacity) {
    ssize_t received = read(fd, request->contents + request->length, capacity - request->length);
    if (received < 0 && errno == EINTR) continue;
    if (received < 0) { request->error = errno; return; }
    if (received == 0) break;
    request->length += (size_t)received;
  }
}

static void read_directory(read_request *request, int fd) {
  /* fdopendir owns the duplicate. The original stays open for the final stat. */
  const int copy = fcntl(fd, F_DUPFD_CLOEXEC, 0);
  if (copy < 0) { request->error = errno; return; }
  DIR *dir = fdopendir(copy);
  if (dir == NULL) { request->error = errno; close(copy); return; }
  request->entries = calloc(request->limit, sizeof(char *));
  if (request->entries == NULL) { request->error = ENOMEM; closedir(dir); return; }
  for (;;) {
    errno = 0;
    struct dirent *entry = readdir(dir);
    if (entry == NULL) { request->error = errno; break; }
    if (strcmp(entry->d_name, ".") == 0 || strcmp(entry->d_name, "..") == 0) continue;
    if (request->count == request->limit) { request->truncated = true; break; }
    char *name = strdup(entry->d_name);
    if (name == NULL) { request->error = ENOMEM; break; }
    request->entries[request->count++] = name;
  }
  closedir(dir);
}

/* Walk one name at a time from the retained directory, with no pathname fallback. */
static int open_target(read_request *request, int flags) {
  if (request->base_fd < 0) return open(request->path, flags);
  int parent = request->base_fd;
  char *segment = request->path;
  for (;;) {
    char *separator = strchr(segment, '/');
    if (separator == NULL) {
      /* A fresh open gives each listing its own directory offset. */
      const int fd = openat(parent, *segment == '\0' ? "." : segment, flags);
      const int error = errno;
      if (parent != request->base_fd) close(parent);
      errno = error;
      return fd;
    }
    *separator = '\0';
    const int next = openat(parent, segment, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW);
    const int error = errno;
    if (parent != request->base_fd) close(parent);
    if (next < 0) { errno = error; return -1; }
    parent = next;
    segment = separator + 1;
  }
}

static void execute_read(napi_env env, void *data) {
  (void)env;
  read_request *request = data;
  const bool file = request->op == READ || request->op == FILE_META;
  const int fd = open_target(request, O_RDONLY | O_CLOEXEC | O_NOFOLLOW_ANY |
    (file ? O_NONBLOCK : O_DIRECTORY));
  if (fd < 0) { request->error = errno; return; }
  struct stat before;
  if (fstat(fd, &before) != 0) { request->error = errno; close(fd); return; }
  if (file && !S_ISREG(before.st_mode)) {
    request->error = EINVAL;
    close(fd);
    return;
  }
  snprintf(request->identity, sizeof(request->identity), "%llu:%llu",
    (unsigned long long)before.st_dev, (unsigned long long)before.st_ino);
  stat_version(&before, request->version, sizeof(request->version));
  if (request->op == READ) read_file(request, fd, &before);
  if (request->op == LIST) read_directory(request, fd);
  if ((request->op == LIST || request->op == READ) && request->error == 0) {
    struct stat after;
    char version[256];
    if (fstat(fd, &after) != 0) request->error = errno;
    else {
      stat_version(&after, version, sizeof(version));
      if (strcmp(request->version, version) != 0) request->error = ESTALE;
    }
  }
  if (request->op == OPEN_DIRECTORY) request->opened_fd = fd;
  else close(fd);
}

#define REQUIRE_OK(operation) do { if ((operation) != napi_ok) return false; } while (0)

static bool marshal_read(napi_env env, read_request *request, napi_value *result) {
  napi_value value;
  REQUIRE_OK(napi_create_object(env, result));
  REQUIRE_OK(napi_create_int32(env, request->error, &value));
  REQUIRE_OK(napi_set_named_property(env, *result, "errno", value));
  if (request->error != 0) return true;
  REQUIRE_OK(napi_create_string_utf8(env, request->version, NAPI_AUTO_LENGTH, &value));
  REQUIRE_OK(napi_set_named_property(env, *result, "version", value));
  REQUIRE_OK(napi_create_string_utf8(env, request->identity, NAPI_AUTO_LENGTH, &value));
  REQUIRE_OK(napi_set_named_property(env, *result, "identity", value));
  if (request->op == LIST) {
    REQUIRE_OK(napi_create_array_with_length(env, request->count, &value));
    for (uint32_t i = 0; i < request->count; i++) {
      napi_value name;
      REQUIRE_OK(napi_create_string_utf8(env, request->entries[i], NAPI_AUTO_LENGTH, &name));
      REQUIRE_OK(napi_set_element(env, value, i, name));
    }
    REQUIRE_OK(napi_set_named_property(env, *result, "entries", value));
    REQUIRE_OK(napi_get_boolean(env, request->truncated, &value));
    REQUIRE_OK(napi_set_named_property(env, *result, "truncated", value));
  }
  if (request->op == READ) {
    REQUIRE_OK(napi_create_buffer_copy(env, request->length, request->contents, NULL, &value));
    REQUIRE_OK(napi_set_named_property(env, *result, "bytes", value));
  }
  if (request->op == OPEN_DIRECTORY) {
    REQUIRE_OK(napi_create_object(env, &value));
    REQUIRE_OK(napi_type_tag_object(env, value, &directory_handle_tag));
    directory_handle *handle = malloc(sizeof(*handle));
    if (handle == NULL) return false;
    handle->fd = request->opened_fd;
    if (napi_wrap(env, value, handle, finalize_handle, NULL, NULL) != napi_ok) {
      free(handle);
      return false;
    }
    request->opened_fd = -1;
    REQUIRE_OK(napi_set_named_property(env, *result, "handle", value));
  }
  return true;
}

static void complete_read(napi_env env, napi_status status, void *data) {
  read_request *request = data;
  if (env != NULL && !request->closing) {
    napi_value result;
    if (status == napi_ok && marshal_read(env, request, &result)) {
      (void)napi_resolve_deferred(env, request->deferred, result);
    } else {
      bool pending = false;
      (void)napi_is_exception_pending(env, &pending);
      if (pending) (void)napi_get_and_clear_last_exception(env, &result);
      else {
        napi_value message;
        (void)napi_create_string_utf8(env, "Scoped read did not complete", NAPI_AUTO_LENGTH, &message);
        (void)napi_create_error(env, NULL, message, &result);
      }
      (void)napi_reject_deferred(env, request->deferred, result);
    }
  }
  release_read(request);
}

static void cancel_read(napi_async_cleanup_hook_handle handle, void *data) {
  (void)handle;
  read_request *request = data;
  request->closing = true;
  (void)napi_cancel_async_work(request->env, request->work);
}

static bool relative_path(const char *path) {
  if (*path == '\0') return true;
  for (const char *segment = path;;) {
    const size_t length = strcspn(segment, "/");
    if (length == 0 || (length == 1 && segment[0] == '.') ||
        (length == 2 && segment[0] == '.' && segment[1] == '.')) return false;
    if (segment[length] == '\0') return true;
    segment += length + 1;
  }
}

static napi_value scoped_close(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value arg, result;
  if (napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) != napi_ok || argc != 1) {
    (void)napi_throw_type_error(env, NULL, "Expected a scoped directory handle");
    return NULL;
  }
  directory_handle *base = unwrap_handle(env, arg);
  if (base == NULL) {
    (void)napi_throw_type_error(env, NULL, "Expected a scoped directory handle");
    return NULL;
  }
  close_handle(base);
  if (napi_get_undefined(env, &result) != napi_ok) return NULL;
  return result;
}

static napi_value scoped_read(napi_env env, napi_callback_info info) {
  size_t argc = 4, length = 0;
  napi_value argv[4];
  directory_handle *base = NULL;
  uint32_t op, limit;
  if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || (argc != 3 && argc != 4) ||
      napi_get_value_string_utf8(env, argv[0], NULL, 0, &length) != napi_ok ||
      napi_get_value_uint32(env, argv[1], &op) != napi_ok || op > OPEN_DIRECTORY ||
      napi_get_value_uint32(env, argv[2], &limit) != napi_ok || limit == 0) {
    (void)napi_throw_type_error(env, NULL, "Expected a path, read operation, and positive limit");
    return NULL;
  }
  if (argc == 4) {
    base = unwrap_handle(env, argv[3]);
    if (base == NULL || base->fd < 0) {
      (void)napi_throw_type_error(env, NULL, "Expected an open scoped directory handle");
      return NULL;
    }
  }
  /* Absolute entry points only open roots. Descendants always require a handle. */
  if (base == NULL && op != OPEN_DIRECTORY) {
    (void)napi_throw_type_error(env, NULL, "Expected a scoped directory handle for relative IO");
    return NULL;
  }
  read_request *request = calloc(1, sizeof(*request));
  if (request == NULL) { (void)napi_throw_error(env, "ENOMEM", "Cannot allocate scoped read"); return NULL; }
  request->env = env;
  request->base_fd = -1;
  request->opened_fd = -1;
  request->op = (operation)op;
  request->limit = limit;
  request->path = malloc(length + 1);
  if (request->path == NULL) { release_read(request); (void)napi_throw_error(env, "ENOMEM", "Cannot allocate path"); return NULL; }
  if (napi_get_value_string_utf8(env, argv[0], request->path, length + 1, NULL) != napi_ok ||
      strlen(request->path) != length ||
      (base == NULL ? request->path[0] != '/' : !relative_path(request->path))) {
    release_read(request);
    (void)napi_throw_type_error(env, NULL, "Invalid scoped directory path");
    return NULL;
  }

  if (base != NULL) {
    request->base_fd = fcntl(base->fd, F_DUPFD_CLOEXEC, 0);
    if (request->base_fd < 0) {
      release_read(request);
      (void)napi_throw_error(env, "ERR_SCOPED_READ_DUP", "Cannot retain scoped directory for IO");
      return NULL;
    }
  }
  napi_value promise, name;
  if (napi_create_promise(env, &request->deferred, &promise) != napi_ok ||
      napi_create_string_utf8(env, "scopedRead", NAPI_AUTO_LENGTH, &name) != napi_ok ||
      napi_create_async_work(env, NULL, name, execute_read, complete_read, request, &request->work) != napi_ok ||
      napi_add_async_cleanup_hook(env, cancel_read, request, &request->cleanup) != napi_ok ||
      napi_queue_async_work(env, request->work) != napi_ok) {
    release_read(request);
    (void)napi_throw_error(env, "ERR_SCOPED_READ_ASYNC", "Cannot queue scoped read");
    return NULL;
  }
  return promise;
}
#endif

napi_status register_scoped_read(napi_env env, napi_value exports) {
#if defined(__APPLE__) && defined(__aarch64__)
  napi_value function;
  napi_status status = napi_create_function(env, "scopedRead", NAPI_AUTO_LENGTH, scoped_read, NULL, &function);
  if (status != napi_ok) return status;
  status = napi_set_named_property(env, exports, "scopedRead", function);
  if (status != napi_ok) return status;
  status = napi_create_function(env, "scopedClose", NAPI_AUTO_LENGTH, scoped_close, NULL, &function);
  return status == napi_ok ? napi_set_named_property(env, exports, "scopedClose", function) : status;
#else
  (void)env;
  (void)exports;
  return napi_ok;
#endif
}
