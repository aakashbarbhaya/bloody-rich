#include "bloodyrichtext.h"

#include <inttypes.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(condition) do { \
    if (!(condition)) { \
        fprintf(stderr, "%s:%d failed: %s\n", __FILE__, __LINE__, #condition); \
        exit(EXIT_FAILURE); \
    } \
} while (0)

// A trap returns the reserved zero and leaves a record. Read the calling thread's record first.
#define EXPECT(call, expected) do { \
    int32_t status = (call); \
    int32_t trap = blood_last_trap_code(); \
    if (trap != 0 || status != (expected)) { \
        fprintf(stderr, "%s:%d %s returned %" PRId32 " (expected %d), trap %" PRId32 "\n", \
                __FILE__, __LINE__, #call, status, (expected), trap); \
        exit(EXIT_FAILURE); \
    } \
} while (0)

// Break the pointer contract on purpose. The reserved status and the trap record
// must both report it, and the next valid call must clear the record.
#define EXPECT_TRAP(call) do { \
    int32_t status = (call); \
    int32_t trap = blood_last_trap_code(); \
    if (trap == 0 || status != BLOODYRICHTEXT_CALL_NOT_COMPLETED) { \
        fprintf(stderr, "%s:%d %s returned %" PRId32 ", trap %" PRId32 " (expected a trap)\n", \
                __FILE__, __LINE__, #call, status, trap); \
        exit(EXIT_FAILURE); \
    } \
} while (0)

static void refuse_bad_pointers(uint64_t h) {
    uint64_t before = 0, n = 0;
    EXPECT(bloodyrichtext_save_length(h, &before), BLOODYRICHTEXT_OK);
    const uint8_t byte = 'x';
    EXPECT_TRAP(bloodyrichtext_save_length(h, NULL));
    EXPECT(bloodyrichtext_save_length(h, &n), BLOODYRICHTEXT_OK);
    CHECK(n == before);
    EXPECT_TRAP(bloodyrichtext_insert_text(h, 0, 0, NULL, 1));
    EXPECT_TRAP(bloodyrichtext_insert_text(h, 0, 0, &byte, SIZE_MAX));
    n = 73;
    EXPECT_TRAP(bloodyrichtext_load(&byte, 1, &n, &n));
    CHECK(n == 73);
    EXPECT(bloodyrichtext_save_length(h, &n), BLOODYRICHTEXT_OK);
    CHECK(n == before);
}

static void leave_thread(void) {
    blood_thread_leave();
    CHECK(blood_last_trap_code() == 0);
}

static uint8_t *read_file(const char *path, size_t *size) {
    FILE *file = fopen(path, "rb");
    if (!file) {
        perror(path);
        exit(EXIT_FAILURE);
    }
    CHECK(fseek(file, 0, SEEK_END) == 0);
    long len = ftell(file);
    CHECK(len > 0);
    *size = (size_t)len;
    uint8_t *data = malloc(*size);
    CHECK(data);
    CHECK(fseek(file, 0, SEEK_SET) == 0);
    CHECK(fread(data, 1, *size, file) == *size);
    CHECK(fclose(file) == 0);
    return data;
}

static void reject(const char *json, int32_t expected, uint64_t at) {
    uint64_t handle = 71, offset = 72;
    EXPECT(bloodyrichtext_load((const uint8_t *)json, strlen(json), &handle, &offset), expected);
    CHECK(handle == 71 && offset == at);
}

// Serial handoff. The creating thread waits until the worker has left Blood.
static void *edit(void *arg) {
    EXPECT(blood_thread_enter(), 0);
    uint64_t h = *(const uint64_t *)arg;
    const uint8_t text[] = "中";
    EXPECT(bloodyrichtext_insert_text(h, 0, 5, text, sizeof text - 1), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_add_mark(h, 0, 3, 12, BLOODYRICHTEXT_MARK_ITALIC), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_remove_mark(h, 0, 8, 12, BLOODYRICHTEXT_MARK_BOLD), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_add_mark(h, 0, 15, 20, BLOODYRICHTEXT_MARK_BOLD), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_add_mark(h, 0, 16, 20, BLOODYRICHTEXT_MARK_ITALIC), BLOODYRICHTEXT_EDIT_NOT_SCALAR_BOUNDARY);
    EXPECT(bloodyrichtext_insert_text(h, 3, 0, text, sizeof text - 1), BLOODYRICHTEXT_EDIT_UNRECOGNIZED_BLOCK);
    leave_thread();
    return NULL;
}

int main(int argc, char **argv) {
    CHECK(argc == 3);
    EXPECT(blood_thread_enter(), 0);
    uint32_t version = 0;
    EXPECT(bloodyrichtext_abi_version(&version), BLOODYRICHTEXT_OK);
    CHECK(version == 1);
    reject("{\"é\":", BLOODYRICHTEXT_DECODE_MALFORMED_JSON, 6);
    reject("\xff", BLOODYRICHTEXT_DECODE_MALFORMED_JSON, 0);
    reject("{\"version\":2,\"format\":\"bloodyrich\"}", BLOODYRICHTEXT_DECODE_NEWER_VERSION, 11);
    reject("{\"version\":0,\"format\":\"bloodyrich\"}", BLOODYRICHTEXT_DECODE_OLDER_VERSION, 11);

    EXPECT(bloodyrichtext_free(0), BLOODYRICHTEXT_INVALID_HANDLE);
    EXPECT(bloodyrichtext_free(UINT64_MAX), BLOODYRICHTEXT_INVALID_HANDLE);

    size_t len;
    uint8_t *input = read_file(argv[1], &len);
    uint64_t h = 0, offset = 72;
    EXPECT(bloodyrichtext_load(input, len, &h, &offset), BLOODYRICHTEXT_OK);
    free(input);
    CHECK(h != 0 && offset == 72);
    EXPECT(bloodyrichtext_insert_text(h, 0, 5, NULL, 0), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_insert_text(h, 0, 4, NULL, 0), BLOODYRICHTEXT_EDIT_NOT_SCALAR_BOUNDARY);
    EXPECT(bloodyrichtext_add_mark(h, 4, 0, 1, BLOODYRICHTEXT_MARK_BOLD), BLOODYRICHTEXT_EDIT_BLOCK_OUT_OF_RANGE);
    EXPECT(bloodyrichtext_remove_mark(h, 0, 0, 1, 3), BLOODYRICHTEXT_INVALID_MARK);
    const uint8_t bad[] = {0xff};
    EXPECT(bloodyrichtext_insert_text(h, 0, 0, bad, sizeof bad), BLOODYRICHTEXT_INVALID_UTF8);

    refuse_bad_pointers(h);

    pthread_t worker;
    CHECK(pthread_create(&worker, NULL, edit, &h) == 0);
    CHECK(pthread_join(worker, NULL) == 0);

    uint8_t *expected = read_file(argv[2], &len);
    uint64_t n = 0;
    EXPECT(bloodyrichtext_save_length(h, &n), BLOODYRICHTEXT_OK);
    CHECK(n == len);
    uint8_t *out = malloc(len);
    CHECK(out);
    memset(out, 0xa5, len);
    n = 73;
    EXPECT(bloodyrichtext_save(h, NULL, 0, &n), BLOODYRICHTEXT_BUFFER_TOO_SMALL);
    CHECK(n == 73);
    EXPECT(bloodyrichtext_save(h, out, len - 1, &n), BLOODYRICHTEXT_BUFFER_TOO_SMALL);
    CHECK(n == 73);
    for (size_t i = 0; i < len; ++i) CHECK(out[i] == 0xa5);
    EXPECT(bloodyrichtext_save(h, out, len, &n), BLOODYRICHTEXT_OK);
    CHECK(n == len && memcmp(out, expected, len) == 0);
    free(out);
    free(expected);

    EXPECT(bloodyrichtext_free(h), BLOODYRICHTEXT_OK);
    n = 74;
    EXPECT(bloodyrichtext_save_length(h, &n), BLOODYRICHTEXT_INVALID_HANDLE);
    CHECK(n == 74);
    EXPECT(bloodyrichtext_free(h), BLOODYRICHTEXT_INVALID_HANDLE);
    leave_thread();
    return 0;
}
