#include "bloodyrichtext.h"

#include <inttypes.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Identify the failed expectation without printing the script's contents.
static size_t script_line;

static void report_line(void) {
    if (script_line) fprintf(stderr, "Editing script failed at line %zu\n", script_line);
}

#define CHECK(condition) do { \
    if (!(condition)) { \
        report_line(); \
        fprintf(stderr, "%s:%d failed: %s\n", __FILE__, __LINE__, #condition); \
        exit(EXIT_FAILURE); \
    } \
} while (0)

// A trap returns the reserved zero and leaves a record. Read the calling thread's record first.
#define EXPECT(call, expected) do { \
    int32_t status = (call); \
    int32_t trap = blood_last_trap_code(); \
    if (trap != 0 || status != (expected)) { \
        report_line(); \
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

enum { SCRIPTED = 200 };
#ifndef FAULTY_BRIDGE
enum { fault = 0 };
#else
// proof/run.sh builds this host a second time and gives it one mistake of a bridge at a time. The
// checks below must stop at it. The ordinary host calls the library directly.
static int fault;
static uint64_t spare[4];
static uint8_t spare_bytes[104];
#define EARLY(n, condition, status) if (fault == (n) && (condition)) return (status)
#define LATE(n, condition, change) if (fault == (n) && (condition)) { change; }

static int session(uint64_t h) { return bloodyrichtext_state_save_length(h, spare) == 1; }
static int document(uint64_t h) { return bloodyrichtext_save_length(h, spare) == 1; }
static int32_t slot(uint64_t h) { return bloodyrichtext_state_clip_losses(h, spare_bytes, 52, spare_bytes + 52, 52); }
// A refused cut names the state the session is in.
static int32_t standing(uint64_t h) { return bloodyrichtext_state_cut(h, spare, spare + 1, spare + 2); }
static int32_t fill(uint64_t h) {
    uint32_t present;
    return bloodyrichtext_state_copy(h, &present, spare, spare + 1, spare + 2);
}
static int unselected(uint64_t h) {
    uint32_t place;
    return bloodyrichtext_state_selection(h, 1, spare_bytes, 64, spare, &place, spare + 1) == 11;
}
static void cancel(uint64_t h) {
    uint32_t changed;
    bloodyrichtext_state_cancel_composition(h, &changed);
}

static int32_t faulty_copy(uint64_t h, uint32_t *present, uint64_t *a, uint64_t *b, uint64_t *c) {
    EARLY(1, !session(h), 1);
    int before = slot(h) == 1;
    const uint32_t flag = *present;
    const uint64_t length = *a;
    int32_t s = bloodyrichtext_state_copy(h, present, a, b, c);
    LATE(74, s == 1 && !*present, *present = flag)
    LATE(75, s == 1 && !*present, *a = length)
    LATE(76, s == 1 && *present, *a = 0)
    LATE(51, s == 1 && !*present, *present = 1)
    LATE(52, s == 1 && !*present, *c = 5)
    LATE(53, s == 1 && *present && !*c, *c = 1)
    // The slot keeps something at a caret.
    LATE(54, s == 1 && !*present && before, uint32_t changed; bloodyrichtext_state_select_all(h, &changed); fill(h))
    return s;
}

static int32_t faulty_cut(uint64_t h, uint64_t *a, uint64_t *b, uint64_t *c) {
    EARLY(2, !session(h), 1);
    int32_t s = bloodyrichtext_state_cut(h, a, b, c);
    EARLY(55, s == 22 && unselected(h), 401);
    EARLY(56, s == 404, 401);
    LATE(57, s == 400, cancel(h))
    LATE(200, s == 22, fill(h))
    LATE(201, s == 22, *a = 0)
    return s;
}

static int32_t faulty_clip(uint64_t h, uint32_t f, uint8_t *p, size_t n, uint64_t *written) {
    static int reads;
    EARLY(3, !session(h), 1);
    EARLY(10, !h && !f, 2);
    EARLY(11, !f && slot(h) == 26, 26);
    EARLY(12, !session(h) && f == 4 && !n, 5);
    EARLY(100 + (int)f, session(h), 1);
    const uint64_t length = *written;
    int32_t s = bloodyrichtext_state_clip(h, f, p, n, written);
    LATE(77, s == 1 && !n, *written = length)
    // An empty flavour reads as one byte. The copy gave the same length.
    if (fault == 53 && s == 1 && !*written) {
        *written = n ? 1 : length;
        if (!n) return 5;
        *p = 'x';
    }
    EARLY(58, s == 26, 2);
    EARLY(59, s == 5 && n, 1);
    LATE(60, s == 5 && n, *p = 0)
    LATE(61, s == 1, ++*written)
    LATE(62, s == 1 && n && ++reads > 3, p[n - 1] ^= 1)
    return s;
}

static int32_t faulty_clip_losses(uint64_t h, uint8_t *p, size_t n, uint8_t *q, size_t m) {
    static int reads;
    EARLY(4, !session(h), 1);
    EARLY(14, !session(h) && !document(h) && h && n < 52, 2);
    EARLY(15, !session(h) && m < 52, 2);
    EARLY(16, n < 52 && slot(h) == 26, 26);
    EARLY(17, m < 52 && slot(h) == 26, 26);
    EARLY(18, n < 52 && slot(h) == 1, 1);
    EARLY(19, m < 52 && slot(h) == 1, 1);
    int32_t s = bloodyrichtext_state_clip_losses(h, p, n, q, m);
    EARLY(63, s == 26, 2);
    LATE(64, s == 1 && ++reads > 1, p[20] = 7)
    return s;
}

static int32_t faulty_clip_discard(uint64_t h) {
    EARLY(5, !session(h), 1);
    EARLY(20, session(h), 1);
    EARLY(21, slot(h) == 26, 26);
    EARLY(202, session(h), 1);
    EARLY(203, slot(h) == 26, fill(h));
    return bloodyrichtext_state_clip_discard(h);
}

static int32_t faulty_paste(uint64_t h, uint32_t mask, const uint8_t *a, size_t i, const uint8_t *b, size_t j,
                            const uint8_t *c, size_t k, uint32_t *flavour, uint8_t *q, size_t m) {
    const size_t limit = 16777216;
    EARLY(6, !session(h) && !mask, 1);
    EARLY(22, mask == 8 && m < 52, 5);
    EARLY(23, mask == 3 && m < 52, 5);
    EARLY(24, !session(h) && mask == 4 && m < 52, 2);
    EARLY(25, session(h) && mask == 4 && m < 52, standing(h));
    EARLY(26, !mask && m < 52, 404);
    EARLY(27, !session(h) && j > limit, 900);
    EARLY(28, !session(h) && k > limit, 900);
    EARLY(29, session(h) && j > limit, 900);
    EARLY(30, session(h) && k > limit, 900);
    EARLY(31, mask == 6 && i, 1);
    EARLY(32, mask == 5 && j, 1);
    EARLY(44, session(h) && mask == 3 && k, 1);
    EARLY(45, session(h) && mask == 8, 404);
    EARLY(48, session(h) && mask == 2 && j == 1, 1);
    EARLY(204, mask == 2, 404);
    EARLY(205, (mask & 2) && !j, 404);
    int32_t s = bloodyrichtext_state_paste(h, mask, a, i, b, j, c, k, flavour, q, m);
    EARLY(65, s == 900 && j, 404);
    EARLY(66, s == 900 && i, 404);
    EARLY(67, s == 900 && k == 2, 406);
    LATE(68, s == 22, bloodyrichtext_state_clip_discard(h))
    LATE(69, s == 22, bloodyrichtext_state_deselect(h))
    LATE(78, s == 22, *flavour = 0)
    LATE(70, s == 900 && i, bloodyrichtext_state_clip_discard(h))
    LATE(71, s == 900 && i, bloodyrichtext_state_deselect(h))
    LATE(72, s == 900 && k == 2, bloodyrichtext_state_clip_discard(h))
    LATE(73, s == 900 && k == 2, bloodyrichtext_state_deselect(h))
    LATE(206, s == 404, *flavour = 0)
    return s;
}

static int32_t faulty_import_html(uint64_t h, const uint8_t *p, size_t n, uint8_t *q, size_t m) {
    EARLY(7, !session(h), 1);
    EARLY(33, !session(h) && n > 16777216 && m == 52, 2);
    EARLY(34, !session(h) && n == 1 && m == 52, 2);
    EARLY(35, n == 1 && m < 52, 902);
    EARLY(36, session(h) && !n && m < 52, 1);
    EARLY(46, session(h) && n == 1, 903);
    EARLY(47, session(h) && n > 16777216, 900);
    int32_t s = bloodyrichtext_state_import_html(h, p, n, q, m);
    LATE(79, s == 901, *q = 0)
    LATE(207, s == 903, *q = 0)
    return s;
}

static int32_t faulty_export_length(uint64_t h, uint32_t f, uint64_t *n) {
    EARLY(8, !session(h), 1);
    EARLY(37, document(h) && f == 1, 2);
    EARLY(110 + (int)f, session(h), 1);
    return bloodyrichtext_state_export_length(h, f, n);
}

static int32_t faulty_export(uint64_t h, uint32_t f, uint8_t *p, size_t n, uint64_t *written, uint8_t *q, size_t m) {
    EARLY(9, !session(h), 1);
    EARLY(39, f == 1 && m < 52, 5);
    EARLY(40, !session(h) && f == 2 && m < 52, 2);
    EARLY(41, !session(h) && f == 2 && !n && m == 52, 5);
    EARLY(120 + (int)f, session(h), 1);
    EARLY(43, session(h) && f == 4 && m < 52, 1);
    int32_t s = bloodyrichtext_state_export(h, f, p, n, written, q, m);
    EARLY(208, s == 5 && n, 1);
    LATE(209, s == 1, bloodyrichtext_state_deselect(h))
    return s;
}

static int32_t faulty_composing(uint64_t h, uint32_t *composing) {
    const uint32_t flag = *composing;
    int32_t s = bloodyrichtext_state_composing(h, composing);
    LATE(80, s == 1 && !*composing, *composing = flag)
    return s;
}

#define bloodyrichtext_state_composing faulty_composing
#define bloodyrichtext_state_copy faulty_copy
#define bloodyrichtext_state_cut faulty_cut
#define bloodyrichtext_state_clip faulty_clip
#define bloodyrichtext_state_clip_losses faulty_clip_losses
#define bloodyrichtext_state_clip_discard faulty_clip_discard
#define bloodyrichtext_state_paste faulty_paste
#define bloodyrichtext_state_import_html faulty_import_html
#define bloodyrichtext_state_export_length faulty_export_length
#define bloodyrichtext_state_export faulty_export
#endif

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
    offset = 72;
    EXPECT(bloodyrichtext_state_new((const uint8_t *)json, strlen(json), &handle, &offset), expected);
    CHECK(handle == 71 && offset == at);
    offset = 72;
    EXPECT(bloodyrichtext_state_replace(0, (const uint8_t *)json, strlen(json), &offset), expected);
    CHECK(offset == at);
    offset = 72;
    uint32_t changed = 73;
    EXPECT(bloodyrichtext_state_update(0, (const uint8_t *)json, strlen(json), &offset, &changed), expected);
    CHECK(offset == at && changed == 73);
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

typedef int32_t (*offset_call)(uint64_t, uint64_t, uint64_t, uint32_t, uint64_t *);

static void check_offset(offset_call call, uint64_t h, uint64_t block, uint64_t at,
                         uint32_t code, int32_t expected, uint64_t answer) {
    uint64_t result = UINT64_MAX;
    EXPECT(call(h, block, at, code, &result), expected);
    CHECK(result == (expected == BLOODYRICHTEXT_OK ? answer : UINT64_MAX));
}

static void check_clusters(const char *path, const char *table) {
    size_t len;
    uint8_t *input = read_file(path, &len);
    uint64_t h = 0, offset = 0;
    EXPECT(bloodyrichtext_load(input, len, &h, &offset), BLOODYRICHTEXT_OK);

    // The fixture is an array of 37 rows of eight small unsigned integers.
    FILE *file = fopen(table, "r");
    CHECK(file);
    char delimiter;
    CHECK(fscanf(file, " %c", &delimiter) == 1 && delimiter == '[');
    for (unsigned i = 0; i < 37; ++i) {
        CHECK(fscanf(file, " %c", &delimiter) == 1 && delimiter == '[');
        unsigned row[8];
        for (unsigned j = 0; j < 8; ++j) {
            CHECK(fscanf(file, " %3u %c", &row[j], &delimiter) == 2);
            CHECK(delimiter == (j == 7 ? ']' : ','));
        }
        CHECK(fscanf(file, " %c", &delimiter) == 1 && delimiter == (i == 36 ? ']' : ','));
        int32_t status = (int32_t)row[7];
        CHECK(status == BLOODYRICHTEXT_OK || status == BLOODYRICHTEXT_EDIT_NOT_SCALAR_BOUNDARY);
        check_offset(bloodyrichtext_host_offset, h, 0, row[0], BLOODYRICHTEXT_UNIT_UTF16, status, row[1]);
        check_offset(bloodyrichtext_host_offset, h, 0, row[0], BLOODYRICHTEXT_UNIT_SCALARS, status, row[2]);
        check_offset(bloodyrichtext_byte_offset, h, 0, row[1], BLOODYRICHTEXT_UNIT_UTF16, status, row[0]);
        if (status == BLOODYRICHTEXT_OK) {
            check_offset(bloodyrichtext_byte_offset, h, 0, row[2], BLOODYRICHTEXT_UNIT_SCALARS, status, row[0]);
        }
        for (uint32_t dir = BLOODYRICHTEXT_DIRECTION_FLOOR; dir <= BLOODYRICHTEXT_DIRECTION_NEXT; ++dir) {
            check_offset(bloodyrichtext_cluster_boundary, h, 0, row[0], dir, status, row[dir + 2]);
        }
    }
    CHECK(fscanf(file, " %c", &delimiter) == EOF && feof(file));
    CHECK(fclose(file) == 0);

    check_offset(bloodyrichtext_host_offset, h, 1, 8, BLOODYRICHTEXT_UNIT_UTF16, BLOODYRICHTEXT_OK, 4);
    check_offset(bloodyrichtext_byte_offset, h, 1, 2, BLOODYRICHTEXT_UNIT_SCALARS, BLOODYRICHTEXT_OK, 8);
    check_offset(bloodyrichtext_cluster_boundary, h, 1, 4, BLOODYRICHTEXT_DIRECTION_CEIL, BLOODYRICHTEXT_OK, 8);

    // The document has two blocks. A bad code is refused before a bad block, and that before a bad offset.
    const offset_call calls[] = {bloodyrichtext_host_offset, bloodyrichtext_byte_offset, bloodyrichtext_cluster_boundary};
    for (unsigned i = 0; i < 3; ++i) {
        const int32_t invalid = i < 2 ? BLOODYRICHTEXT_INVALID_UNIT : BLOODYRICHTEXT_INVALID_DIRECTION;
        const uint32_t last = i < 2 ? BLOODYRICHTEXT_UNIT_SCALARS : BLOODYRICHTEXT_DIRECTION_NEXT;
        check_offset(calls[i], h, 0, 0, 0, invalid, 0);
        check_offset(calls[i], h, 2, UINT64_MAX, last + 1, invalid, 0);
        check_offset(calls[i], h, 2, UINT64_MAX, last, BLOODYRICHTEXT_EDIT_BLOCK_OUT_OF_RANGE, 0);
        check_offset(calls[i], h, 0, UINT64_MAX, last, BLOODYRICHTEXT_EDIT_OFFSET_OUT_OF_RANGE, 0);
    }

    uint8_t *out = malloc(len);
    CHECK(out);
    uint64_t written = 0;
    EXPECT(bloodyrichtext_save(h, out, len, &written), BLOODYRICHTEXT_OK);
    CHECK(written == len && memcmp(out, input, len) == 0);
    free(out);
    free(input);
    EXPECT(bloodyrichtext_free(h), BLOODYRICHTEXT_OK);
}

// Keep every output under a sentinel, including the unused tail of an ID.
typedef struct {
    uint8_t id[64], losses[BLOODYRICHTEXT_LOSS_RECORD_BYTES], html_losses[BLOODYRICHTEXT_LOSS_RECORD_BYTES];
    uint64_t len, offset, end;
    union { uint64_t count; uint32_t warning; };
    uint32_t place, other;
} Outputs;

static void untouched(const Outputs *out) {
    const unsigned char *bytes = (const unsigned char *)out;
    for (size_t i = 0; i < sizeof *out; ++i) CHECK(bytes[i] == 0xa5);
}

#define REFUSE(call, expected) do { \
    memset(&out, 0xa5, sizeof out); \
    EXPECT(call, BLOODYRICHTEXT_##expected); \
    untouched(&out); \
} while (0)

#define TEXT(s) (const uint8_t *)(s), (sizeof(s) - 1)
#define READ_END(h, end, cap) bloodyrichtext_state_selection(h, end, out.id, cap, &out.len, &out.place, &out.offset)

static uint64_t open_state(const uint8_t *json, size_t len) {
    uint64_t h = 0, offset = 72;
    EXPECT(bloodyrichtext_state_new(json, len, &h, &offset), BLOODYRICHTEXT_OK);
    CHECK(h && offset == 72);
    return h;
}

static const uint8_t valid_draft[] =
    "{\"format\":\"bloodyrichtext-draft\",\"version\":1,\"account\":null,\"document_id\":null,\"base\":null,"
    "\"document\":{\"format\":\"bloodyrichtext\",\"version\":1,\"blocks\":[]}}";

static void bad_state(uint64_t h) {
    Outputs out;
    const uint8_t json[] = "{\"format\":\"bloodyrichtext\",\"version\":1,\"blocks\":[]}";
    REFUSE(bloodyrichtext_state_copy(h, &out.place, &out.len, &out.offset, &out.end), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_cut(h, &out.len, &out.offset, &out.end), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_clip(h, 1, out.id, 64, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_clip_losses(h, out.losses, 52, out.html_losses, 52), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_clip_discard(h), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_paste(h, 0, NULL, 0, NULL, 0, NULL, 0, &out.place, out.losses, 52), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_import_html(h, NULL, 0, out.losses, 52), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_export_length(h, 2, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_export(h, 4, out.id, 64, &out.len, out.losses, 52), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_replace(h, TEXT(json), &out.offset), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_update(h, TEXT(json), &out.offset, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_revision(h, &out.len, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_set_policy(h, 1, 2), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_policy(h, &out.place, &out.other), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_link(h, &out.place, &out.offset, &out.end, &out.other, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_link_destination(h, out.id, sizeof out.id, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_set_document_id(h, 0, NULL, 0), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_document_id(h, out.id, sizeof out.id, &out.len, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_change(h, &out.len, &out.offset, &out.end), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_take_change(h, 1, &out.place, &out.len, &out.offset, &out.end,
                                            &out.other, &out.count), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_status(h, &out.place, &out.other, &out.warning, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_due(h, 1, &out.place, &out.other, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_timing(h, 1, 1, 0, 0), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_begin(h, &out.len, &out.count, &out.offset, &out.end), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_finish(h, 1, 1, TEXT("r"), &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_draft(h, 0, 0, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_copy(h, 0, 0, TEXT("r"), &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_restart(h, 0, 0, NULL, 0, 0), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_base(h, out.id, sizeof out.id, &out.len, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_rebase(h, TEXT("r"), &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_draft_discard(h), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_draft_length(h, 0, NULL, 0, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_draft(h, 0, NULL, 0, out.id, sizeof out.id, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_draft_restore(h, TEXT(valid_draft), 1), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_set_read_only(h, 1), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_read_only(h, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_free(h), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save_length(h, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_save(h, out.id, sizeof out.id, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_select(h, TEXT("title"), 1, 0, TEXT("title"), 1, 0), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_deselect(h), INVALID_HANDLE);
    REFUSE(READ_END(h, 1, 64), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_move(h, 1, 1, 0, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_select_all(h, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_run(h, 2, 0, NULL, 0), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_available(h, 2, 0, NULL, 0, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_coverage(h, 1, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_begin_composition(h), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_update_composition(h, NULL, 0), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_commit_composition(h, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_cancel_composition(h, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_composing(h, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_undo(h, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_redo(h, &out.place), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_history(h, &out.place, &out.other), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_close_history_group(h), INVALID_HANDLE);
    REFUSE(bloodyrichtext_state_seed_block_ids(h, TEXT("web")), INVALID_HANDLE);
}

static void bad_document(uint64_t h) {
    Outputs out;
    REFUSE(bloodyrichtext_free(h), INVALID_HANDLE);
    REFUSE(bloodyrichtext_save_length(h, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_save(h, out.id, sizeof out.id, &out.len), INVALID_HANDLE);
    REFUSE(bloodyrichtext_insert_text(h, 0, 0, NULL, 0), INVALID_HANDLE);
    REFUSE(bloodyrichtext_add_mark(h, 0, 0, 1, 1), INVALID_HANDLE);
    REFUSE(bloodyrichtext_remove_mark(h, 0, 0, 1, 1), INVALID_HANDLE);
}

static Outputs endpoint(uint64_t h, uint32_t end) {
    Outputs out;
    memset(&out, 0xa5, sizeof out);
    int32_t result = READ_END(h, end, sizeof out.id);
    CHECK(blood_last_trap_code() == 0);
    if (result == BLOODYRICHTEXT_NO_SELECTION) {
        untouched(&out);
        out.len = 0;
    } else {
        CHECK(result == BLOODYRICHTEXT_OK && out.len > 0 && out.len <= sizeof out.id);
        for (size_t i = out.len; i < sizeof out.id; ++i) CHECK(out.id[i] == 0xa5);
    }
    return out;
}

static void expect_end(uint64_t h, uint32_t end, const uint8_t *id, size_t len, uint32_t place, uint64_t offset) {
    Outputs actual = endpoint(h, end);
    CHECK(actual.len == len && memcmp(actual.id, id, len) == 0);
    CHECK(actual.place == place && actual.offset == offset);
}

typedef struct {
    uint8_t *json;
    uint64_t len;
    Outputs anchor, head;
    uint64_t epoch, revision, queued, attempt;
    uint32_t origin, disabled, hidden, saving, failure, warning, read_only;
    uint8_t name[256], base[256];
    uint64_t name_len, base_len;
} Snapshot;

static Snapshot snapshot(uint64_t h) {
    Snapshot s;
    EXPECT(bloodyrichtext_state_save_length(h, &s.len), BLOODYRICHTEXT_OK);
    CHECK(s.len > 0 && s.len < SIZE_MAX);
    s.json = malloc(s.len + 1);
    CHECK(s.json);
    s.json[s.len] = 0xa5;
    uint64_t written = 0;
    EXPECT(bloodyrichtext_state_save(h, s.json, s.len + 1, &written), BLOODYRICHTEXT_OK);
    CHECK(written == s.len && s.json[s.len] == 0xa5);
    EXPECT(bloodyrichtext_state_revision(h, &s.revision, &s.origin), BLOODYRICHTEXT_OK);
    uint64_t revision;
    EXPECT(bloodyrichtext_state_change(h, &s.epoch, &revision, &s.queued), BLOODYRICHTEXT_OK);
    CHECK(s.revision == revision);
    EXPECT(bloodyrichtext_state_save_status(h, &s.saving, &s.failure, &s.warning, &s.attempt), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_state_policy(h, &s.disabled, &s.hidden), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_state_read_only(h, &s.read_only), BLOODYRICHTEXT_OK);
    uint32_t present;
    EXPECT(bloodyrichtext_state_document_id(h, s.name, sizeof s.name, &s.name_len, &present), BLOODYRICHTEXT_OK);
    CHECK(s.name_len <= sizeof s.name && present == (s.name_len != 0));
    EXPECT(bloodyrichtext_state_save_base(h, s.base, sizeof s.base, &s.base_len, &present), BLOODYRICHTEXT_OK);
    CHECK(s.base_len <= sizeof s.base && present == (s.base_len != 0));
    s.anchor = endpoint(h, BLOODYRICHTEXT_END_ANCHOR);
    s.head = endpoint(h, BLOODYRICHTEXT_END_HEAD);
    return s;
}

static void unchanged(uint64_t h, Snapshot before) {
    Snapshot after = snapshot(h);
    CHECK(before.len == after.len && memcmp(before.json, after.json, before.len) == 0);
    CHECK(memcmp(&before.anchor, &after.anchor, sizeof before.anchor) == 0);
    CHECK(memcmp(&before.head, &after.head, sizeof before.head) == 0);
    CHECK(before.revision == after.revision && before.origin == after.origin);
    CHECK(before.disabled == after.disabled && before.hidden == after.hidden);
    CHECK(before.epoch == after.epoch && before.queued == after.queued);
    CHECK(before.saving == after.saving && before.failure == after.failure);
    CHECK(before.warning == after.warning && before.attempt == after.attempt);
    CHECK(before.read_only == after.read_only);
    CHECK(before.name_len == after.name_len && !memcmp(before.name, after.name, before.name_len));
    CHECK(before.base_len == after.base_len && !memcmp(before.base, after.base, before.base_len));
    free(before.json);
    free(after.json);
}

typedef int32_t (*name_read)(uint64_t, uint8_t *, size_t, uint64_t *, uint32_t *);

static void expect_name(name_read read, uint64_t h, const uint8_t *name, size_t n) {
    Outputs out;
    uint8_t bytes[256];
    CHECK(n <= sizeof bytes);
    memset(bytes, 0xa5, sizeof bytes);
    if (n) {
        REFUSE(read(h, bytes, n - 1, &out.len, &out.place), BUFFER_TOO_SMALL);
        for (size_t i = 0; i < sizeof bytes; ++i) CHECK(bytes[i] == 0xa5);
    }
    memset(&out, 0xa5, sizeof out);
    EXPECT(read(h, bytes, n ? n : sizeof bytes, &out.len, &out.place), BLOODYRICHTEXT_OK);
    CHECK(out.place == (n != 0) && out.len == n);
    CHECK(!n || memcmp(bytes, name, n) == 0);
    for (size_t i = n; i < sizeof bytes; ++i) CHECK(bytes[i] == 0xa5);
}

static void bad_arguments(uint64_t h) {
    Outputs out;
    uint8_t long_id[257] = {0};
    REFUSE(bloodyrichtext_state_set_document_id(h, 1, long_id, sizeof long_id), INVALID_DOCUMENT_ID);
    REFUSE(bloodyrichtext_state_set_document_id(h, 1, NULL, 0), INVALID_DOCUMENT_ID);
    REFUSE(bloodyrichtext_state_set_document_id(h, 0, TEXT("x")), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_set_document_id(h, 2, NULL, 0), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_set_document_id(h, 1, TEXT("\xff")), INVALID_UTF8);
    REFUSE(bloodyrichtext_state_save_finish(h, 1, 0, TEXT("r"), &out.place), INVALID_OUTCOME);
    REFUSE(bloodyrichtext_state_save_finish(h, 1, 6, TEXT("r"), &out.place), INVALID_OUTCOME);
    REFUSE(bloodyrichtext_state_set_read_only(h, 2), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_save_restart(h, 1, 0, NULL, 0, 0), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_save_finish(h, 1, 2, TEXT("r"), &out.place), INVALID_ARGUMENT);
    for (size_t i = 0; i < 256; i += 2) {
        long_id[i] = 0xc3;
        long_id[i + 1] = 0xa9;
    }
    long_id[256] = 'x';
    for (size_t n = 0; n <= sizeof long_id; n += sizeof long_id) {
        REFUSE(bloodyrichtext_state_save_restart(h, 1, 1, long_id, n, 1), INVALID_HOST_REVISION);
        REFUSE(bloodyrichtext_state_save_finish(h, 1, 1, long_id, n, &out.place), INVALID_HOST_REVISION);
        REFUSE(bloodyrichtext_state_save_rebase(h, long_id, n, &out.place), INVALID_HOST_REVISION);
        REFUSE(bloodyrichtext_state_save_copy(h, 0, 0, long_id, n, &out.place), INVALID_HOST_REVISION);
        REFUSE(bloodyrichtext_state_draft_length(h, 1, long_id, n, &out.len), INVALID_ACCOUNT_ID);
        REFUSE(bloodyrichtext_state_draft(h, 1, long_id, n, out.id, sizeof out.id, &out.len), INVALID_ACCOUNT_ID);
    }
    REFUSE(bloodyrichtext_state_save_restart(h, 0, 1, TEXT("\xff"), 1), INVALID_UTF8);
    REFUSE(bloodyrichtext_state_draft_length(h, 1, TEXT("\xff"), &out.len), INVALID_UTF8);
    REFUSE(bloodyrichtext_state_save_timing(h, 2, 0, 0, 0), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_save_timing(h, 1, 0, 2, 0), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_save_timing(h, 0, 1, 0, 0), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_save_timing(h, 0, 0, 1, 0), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_save_timing(h, 0, 0, 0, 1), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_save_timing(h, 1, 1, 0, 1), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_select(h, TEXT("\xff"), 0, 0, TEXT(""), 0, 0), INVALID_BLOCK_ID);
    REFUSE(bloodyrichtext_state_select(h, TEXT("title"), 0, 0, TEXT(""), 0, 0), INVALID_PLACE);
    REFUSE(bloodyrichtext_state_select(h, TEXT("title"), 1, 0, TEXT(" "), 0, 0), INVALID_BLOCK_ID);
    REFUSE(bloodyrichtext_state_select(h, TEXT("title"), 1, 0, TEXT("title"), 4, 0), INVALID_PLACE);
    REFUSE(READ_END(h, 3, 64), INVALID_END);
    REFUSE(bloodyrichtext_state_move(h, 6, 1, 0, &out.place), INVALID_MOTION);
    REFUSE(bloodyrichtext_state_move(h, 1, 3, 0, &out.place), INVALID_MOTION);
    REFUSE(bloodyrichtext_state_move(h, 1, 1, 2, &out.place), INVALID_MOTION);
    REFUSE(bloodyrichtext_state_coverage(h, 99, &out.place), INVALID_MARK);
    REFUSE(bloodyrichtext_state_seed_block_ids(h, TEXT("\xff")), INVALID_BLOCK_ID);
    REFUSE(bloodyrichtext_state_seed_block_ids(h, TEXT(" ")), INVALID_BLOCK_ID);
    REFUSE(bloodyrichtext_state_seed_block_ids(h, TEXT("12345678901234567890123456789012345678901234")), INVALID_BLOCK_ID);
    REFUSE(bloodyrichtext_state_set_policy(h, 8192, 0), INVALID_FEATURE);
    REFUSE(bloodyrichtext_state_set_policy(h, 0, 8192), INVALID_FEATURE);
    REFUSE(bloodyrichtext_state_update_composition(h, TEXT("\xff")), INVALID_UTF8);
    const struct { uint32_t command, param; const char *arg; int32_t error; } cases[] = {
        {18, 2, "\xff", BLOODYRICHTEXT_INVALID_ARGUMENT},
        {18, 2, "/é", BLOODYRICHTEXT_INVALID_UTF8},
        {18, 1, "\xff", BLOODYRICHTEXT_INVALID_UTF8},
        {18, 1, "x\xff", BLOODYRICHTEXT_INVALID_UTF8},
        {18, 1, "x", BLOODYRICHTEXT_INVALID_LINK},
        {99, 1, "\xff", BLOODYRICHTEXT_INVALID_COMMAND},
        {5, 0, "\xff", BLOODYRICHTEXT_INVALID_MARK},
        {1, 1, "\xff", BLOODYRICHTEXT_INVALID_ARGUMENT},
        {1, 0, "\xff", BLOODYRICHTEXT_INVALID_UTF8},
        {2, 0, "\xff", BLOODYRICHTEXT_INVALID_UTF8},
        {2, 0, "x", BLOODYRICHTEXT_INVALID_ARGUMENT},
        {6, 0, "\xff", BLOODYRICHTEXT_INVALID_UTF8},
        {6, 0, "x", BLOODYRICHTEXT_INVALID_LINK},
        {7, 0, "x", BLOODYRICHTEXT_INVALID_ARGUMENT},
    };
    for (size_t i = 0; i < sizeof cases / sizeof *cases; ++i) {
        const uint8_t *arg = (const uint8_t *)cases[i].arg;
        size_t len = strlen(cases[i].arg);
        EXPECT(bloodyrichtext_state_run(h, cases[i].command, cases[i].param, arg, len), cases[i].error);
        memset(&out, 0xa5, sizeof out);
        EXPECT(bloodyrichtext_state_available(h, cases[i].command, cases[i].param, arg, len, &out.place), cases[i].error);
        untouched(&out);
    }
}

static void bad_positions(uint64_t h) {
    const struct { const char *id; uint32_t place; uint64_t at; int32_t error; } cases[] = {
        {"missing", 1, 0, BLOODYRICHTEXT_POSITION_UNKNOWN_BLOCK},
        {"answer", 1, 0, BLOODYRICHTEXT_POSITION_INERT_ANCESTOR},
        {"poll", 1, 0, BLOODYRICHTEXT_POSITION_NOT_TEXT},
        {"title", 2, 0, BLOODYRICHTEXT_POSITION_NOT_ATOMIC},
        {"title", 1, 999, BLOODYRICHTEXT_POSITION_OFFSET_OUT_OF_RANGE},
        {"title", 1, 4, BLOODYRICHTEXT_POSITION_NOT_SCALAR_BOUNDARY},
    };
    for (size_t i = 0; i < sizeof cases / sizeof *cases; ++i) {
        const uint8_t *id = (const uint8_t *)cases[i].id;
        size_t n = strlen(cases[i].id);
        EXPECT(bloodyrichtext_state_select(h, id, n, cases[i].place, cases[i].at, TEXT("missing"), 1, 0), cases[i].error);
        EXPECT(bloodyrichtext_state_select(h, TEXT("title"), 1, 0, id, n, cases[i].place, cases[i].at), cases[i].error);
    }
}

static void check_history(uint64_t h, uint32_t undo, uint32_t redo) {
    uint32_t a = 99, b = 99;
    EXPECT(bloodyrichtext_state_history(h, &a, &b), BLOODYRICHTEXT_OK);
    CHECK(a == undo && b == redo);
}

#define FLAG(call, expected) do { \
    value = 99; \
    EXPECT(call, BLOODYRICHTEXT_OK); \
    CHECK(value == (expected)); \
} while (0)

static void check_session(uint64_t h) {
    Outputs out;
    uint32_t value;
    memset(&out, 0xa5, sizeof out);
    EXPECT_TRAP(bloodyrichtext_state_create(NULL));
    EXPECT_TRAP(bloodyrichtext_state_set_document_id(h, 1, NULL, 1));
    EXPECT_TRAP(bloodyrichtext_state_document_id(h, NULL, 1, &out.len, &out.place));
    EXPECT_TRAP(bloodyrichtext_state_document_id(h, NULL, 0, &out.len, NULL));
    EXPECT_TRAP(bloodyrichtext_state_document_id(h, (uint8_t *)&out.len, 1, &out.len, &out.place));
    EXPECT_TRAP(bloodyrichtext_state_change(h, NULL, &out.offset, &out.end));
    EXPECT_TRAP(bloodyrichtext_state_change(h, &out.len, &out.offset, &out.len));
    EXPECT_TRAP(bloodyrichtext_state_take_change(h, 1, &out.place, &out.len, &out.offset, &out.end, &out.other, NULL));
    EXPECT_TRAP(bloodyrichtext_state_take_change(h, 1, &out.place, &out.len, &out.offset, &out.end, &out.place, &out.count));
    EXPECT_TRAP(bloodyrichtext_state_save_status(h, &out.place, NULL, &out.warning, &out.len));
    EXPECT_TRAP(bloodyrichtext_state_save_status(h, &out.place, &out.other, &out.place, &out.len));
    EXPECT_TRAP(bloodyrichtext_state_save_due(h, 0, NULL, &out.other, &out.len));
    EXPECT_TRAP(bloodyrichtext_state_save_due(h, 0, &out.place, &out.place, &out.len));
    EXPECT_TRAP(bloodyrichtext_state_save_begin(h, &out.len, NULL, &out.offset, &out.end));
    EXPECT_TRAP(bloodyrichtext_state_save_begin(h, &out.len, &out.len, &out.offset, &out.end));
    EXPECT_TRAP(bloodyrichtext_state_save_finish(h, 1, 1, TEXT("r"), NULL));
    EXPECT_TRAP(bloodyrichtext_state_save_draft(h, 0, 0, NULL));
    EXPECT_TRAP(bloodyrichtext_state_save_copy(h, 0, 0, TEXT("r"), NULL));
    EXPECT_TRAP(bloodyrichtext_state_save_restart(h, 0, 1, NULL, 1, 0));
    EXPECT_TRAP(bloodyrichtext_state_save_base(h, NULL, 1, &out.len, &out.place));
    EXPECT_TRAP(bloodyrichtext_state_save_base(h, (uint8_t *)&out.len, 1, &out.len, &out.place));
    EXPECT_TRAP(bloodyrichtext_state_save_rebase(h, TEXT("r"), NULL));
    EXPECT_TRAP(bloodyrichtext_state_draft_length(h, 0, NULL, 0, NULL));
    EXPECT_TRAP(bloodyrichtext_state_draft(h, 0, NULL, 0, (uint8_t *)&out.len, 1, &out.len));
    EXPECT_TRAP(bloodyrichtext_draft_check(TEXT(valid_draft), 0, NULL, 0, 0, NULL, 0, 0, NULL, 0, NULL));
    EXPECT_TRAP(bloodyrichtext_state_draft_restore(h, NULL, 1, 0));
    EXPECT_TRAP(bloodyrichtext_state_read_only(h, NULL));
    EXPECT_TRAP(bloodyrichtext_state_replace(h, NULL, 1, &out.offset));
    EXPECT_TRAP(bloodyrichtext_state_replace(h, NULL, 0, NULL));
    EXPECT_TRAP(bloodyrichtext_state_replace(h, (uint8_t *)&out.offset, 1, &out.offset));
    EXPECT_TRAP(bloodyrichtext_state_update(h, NULL, 1, &out.offset, &out.place));
    EXPECT_TRAP(bloodyrichtext_state_update(h, NULL, 0, &out.offset, NULL));
    EXPECT_TRAP(bloodyrichtext_state_update(h, NULL, 0, &out.offset, (uint32_t *)&out.offset));
    EXPECT_TRAP(bloodyrichtext_state_revision(h, NULL, &out.place));
    EXPECT_TRAP(bloodyrichtext_state_revision(h, &out.len, (uint32_t *)&out.len));
    EXPECT_TRAP(bloodyrichtext_state_policy(h, NULL, &out.other));
    EXPECT_TRAP(bloodyrichtext_state_policy(h, &out.place, &out.place));
    EXPECT_TRAP(bloodyrichtext_state_link(h, &out.place, NULL, &out.end, &out.other, &out.len));
    EXPECT_TRAP(bloodyrichtext_state_link(h, &out.place, &out.end, &out.end, &out.other, &out.len));
    EXPECT_TRAP(bloodyrichtext_state_link_destination(h, NULL, 1, &out.len));
    EXPECT_TRAP(bloodyrichtext_state_link_destination(h, NULL, 0, NULL));
    EXPECT_TRAP(bloodyrichtext_state_link_destination(h, (uint8_t *)&out.len, 1, &out.len));
    EXPECT_TRAP(bloodyrichtext_state_history(h, NULL, &out.other));
    EXPECT_TRAP(bloodyrichtext_state_history(h, &out.other, &out.other));
    EXPECT_TRAP(bloodyrichtext_state_selection(h, 1, NULL, 1, &out.len, &out.place, &out.offset));
    EXPECT_TRAP(bloodyrichtext_state_selection(h, 1, out.id, 64, &out.len, &out.place, &out.len));
    untouched(&out);
    check_history(h, 0, 0);
    REFUSE(READ_END(h, 1, 64), NO_SELECTION);
    REFUSE(bloodyrichtext_state_link_destination(h, NULL, 0, &out.len), NO_LINK);
    EXPECT(bloodyrichtext_state_set_policy(h, BLOODYRICHTEXT_FEATURE_BOLD, BLOODYRICHTEXT_FEATURE_ITALIC), BLOODYRICHTEXT_OK);
    Snapshot restricted = snapshot(h);
    CHECK(restricted.disabled == 1 && restricted.hidden == 2);
    REFUSE(bloodyrichtext_state_set_policy(h, 8192, 0), INVALID_FEATURE);
    EXPECT(bloodyrichtext_state_policy(h, &out.place, &out.other), BLOODYRICHTEXT_OK);
    CHECK(out.place == 1 && out.other == 2);
    REFUSE(bloodyrichtext_state_set_policy(h, 0, 8192), INVALID_FEATURE);
    REFUSE(bloodyrichtext_state_run(h, 5, 1, NULL, 0), COMMAND_DISABLED);
    FLAG(bloodyrichtext_state_available(h, 5, 1, NULL, 0, &value), 0);
    unchanged(h, restricted);
    EXPECT(bloodyrichtext_state_set_policy(h, 0, 0), BLOODYRICHTEXT_OK);
    REFUSE(bloodyrichtext_state_begin_composition(h), COMPOSITION_NO_SELECTION);
    REFUSE(bloodyrichtext_state_update_composition(h, NULL, 0), COMPOSITION_NOT_COMPOSING);
    REFUSE(bloodyrichtext_state_commit_composition(h, &out.place), COMPOSITION_NOT_COMPOSING);
    REFUSE(bloodyrichtext_state_run(h, 3, 0, NULL, 0), COMMAND_NO_SELECTION);
    FLAG(bloodyrichtext_state_cancel_composition(h, &value), 0);
    FLAG(bloodyrichtext_state_composing(h, &value), 0);
    FLAG(bloodyrichtext_state_undo(h, &value), 0);
    FLAG(bloodyrichtext_state_redo(h, &value), 0);
    FLAG(bloodyrichtext_state_move(h, 1, 1, 0, &value), 0);
    EXPECT(bloodyrichtext_state_select(h, TEXT("title"), 1, 0, TEXT("title"), 1, 5), BLOODYRICHTEXT_OK);
    FLAG(bloodyrichtext_state_coverage(h, 1, &value), BLOODYRICHTEXT_COVERAGE_ACTIVE);
    FLAG(bloodyrichtext_state_coverage(h, 2, &value), BLOODYRICHTEXT_COVERAGE_INACTIVE);
    FLAG(bloodyrichtext_state_available(h, 2, 0, NULL, 0, &value), 1);
    Snapshot before = snapshot(h);
    REFUSE(READ_END(h, 1, 4), BUFFER_TOO_SMALL);
    REFUSE(bloodyrichtext_state_save(h, out.id, 64, &out.len), BUFFER_TOO_SMALL);
    expect_name(bloodyrichtext_state_document_id, h, NULL, 0);
    uint8_t name[256] = {0};
    name[255] = 'x';
    EXPECT(bloodyrichtext_state_set_document_id(h, 1, name, 1), BLOODYRICHTEXT_OK);
    expect_name(bloodyrichtext_state_document_id, h, name, 1);
    EXPECT(bloodyrichtext_state_set_document_id(h, 1, name, sizeof name), BLOODYRICHTEXT_OK);
    expect_name(bloodyrichtext_state_document_id, h, name, sizeof name);
    bad_arguments(0);
    bad_arguments(h);
    expect_name(bloodyrichtext_state_document_id, h, name, sizeof name);
    EXPECT(bloodyrichtext_state_set_document_id(h, 0, NULL, 0), BLOODYRICHTEXT_OK);
    expect_name(bloodyrichtext_state_document_id, h, NULL, 0);
    bad_positions(h);
    unchanged(h, before);
    EXPECT(bloodyrichtext_state_select(h, TEXT("poll"), 3, 8, TEXT("poll"), 2, 7), BLOODYRICHTEXT_OK);
    expect_end(h, 1, TEXT("poll"), 3, 0);
    expect_end(h, 2, TEXT("poll"), 2, 0);
    EXPECT(bloodyrichtext_state_select(h, TEXT("title"), 1, 0, TEXT("title"), 1, 16), BLOODYRICHTEXT_OK);
    FLAG(bloodyrichtext_state_coverage(h, 1, &value), BLOODYRICHTEXT_COVERAGE_MIXED);
    EXPECT(bloodyrichtext_state_run(h, 2, 0, NULL, 0), BLOODYRICHTEXT_OK);
    check_history(h, 1, 0);
    before = snapshot(h);
    EXPECT(bloodyrichtext_state_begin_composition(h), BLOODYRICHTEXT_OK);
    FLAG(bloodyrichtext_state_composing(h, &value), 1);
    EXPECT(bloodyrichtext_state_update_composition(h, TEXT("仮")), BLOODYRICHTEXT_OK);
    REFUSE(bloodyrichtext_state_begin_composition(h), COMPOSITION_ALREADY_COMPOSING);
    REFUSE(bloodyrichtext_state_run(h, 3, 0, NULL, 0), COMMAND_COMPOSING);
    FLAG(bloodyrichtext_state_available(h, 3, 0, NULL, 0, &value), 0);
    check_history(h, 0, 0);
    REFUSE(bloodyrichtext_state_undo(h, &out.place), HISTORY_COMPOSING);
    REFUSE(bloodyrichtext_state_redo(h, &out.place), HISTORY_COMPOSING);
    unchanged(h, before);
    FLAG(bloodyrichtext_state_cancel_composition(h, &value), 1);
    EXPECT(bloodyrichtext_state_begin_composition(h), BLOODYRICHTEXT_OK);
    FLAG(bloodyrichtext_state_commit_composition(h, &value), 0);
    FLAG(bloodyrichtext_state_undo(h, &value), 1);
    check_history(h, 0, 1);
    FLAG(bloodyrichtext_state_move(h, 3, 1, 0, &value), 1);
    FLAG(bloodyrichtext_state_move(h, 4, 2, 0, &value), 1);
    FLAG(bloodyrichtext_state_select_all(h, &value), 1);
    FLAG(bloodyrichtext_state_select_all(h, &value), 0);
    EXPECT(bloodyrichtext_state_begin_composition(h), BLOODYRICHTEXT_OK);
    FLAG(bloodyrichtext_state_commit_composition(h, &value), 1);
    expect_end(h, 2, TEXT("title"), 1, 0);
}

typedef struct { uint8_t *p; size_t n; } Field;
typedef struct { const char *name; uint32_t code; } Code;

static int matches(Field f, const char *s) {
    return f.n == strlen(s) && memcmp(f.p, s, f.n) == 0;
}

static Field take(Field *line, uint8_t separator) {
    CHECK(line->p);
    Field part = *line;
    uint8_t *split = memchr(part.p, separator, part.n);
    if (split) {
        part.n = (size_t)(split - part.p);
        line->p = split + 1;
        line->n -= part.n + 1;
    } else {
        *line = (Field){NULL, 0};
    }
    return part;
}

static uint64_t decimal(Field f, uint64_t max) {
    CHECK(f.n > 0);
    uint64_t n = 0;
    for (size_t i = 0; i < f.n; ++i) {
        CHECK(f.p[i] >= '0' && f.p[i] <= '9');
        unsigned digit = f.p[i] - '0';
        CHECK(n <= (max - digit) / 10);
        n = 10 * n + digit;
    }
    return n;
}

static uint32_t named(Field f, const Code *table) {
    for (size_t i = 0; table[i].name; ++i) {
        if (matches(f, table[i].name)) return table[i].code;
    }
    report_line();
    fputs("Unknown editing script name\n", stderr);
    exit(EXIT_FAILURE);
}

static Field argument(Field rest) {
    size_t n = 0;
    for (size_t i = 0; i < rest.n; ++i) {
        uint8_t c = rest.p[i];
        if (c == '\\' && i + 1 < rest.n && (rest.p[i + 1] == '\\' || rest.p[i + 1] == 'n')) {
            c = rest.p[++i] == 'n' ? '\n' : '\\';
        }
        rest.p[n++] = c;
    }
    return (Field){rest.p, n};
}

typedef struct { Field id; uint32_t place; uint64_t offset; } Position;

static Position position(Field *line) {
    static const Code places[] = {
        {"o", BLOODYRICHTEXT_PLACE_OFFSET}, {"b", BLOODYRICHTEXT_PLACE_BEFORE},
        {"a", BLOODYRICHTEXT_PLACE_AFTER}, {NULL, 0}
    };
    Position pos;
    pos.id = take(line, ' ');
    pos.place = named(take(line, ' '), places);
    pos.offset = decimal(take(line, ' '), UINT64_MAX);
    return pos;
}

static void command(uint64_t h, Field line, int refused) {
    static const Code commands[] = {
        {"insert_text", BLOODYRICHTEXT_COMMAND_INSERT_TEXT},
        {"delete_selection", BLOODYRICHTEXT_COMMAND_DELETE_SELECTION},
        {"delete_backward", BLOODYRICHTEXT_COMMAND_DELETE_BACKWARD},
        {"delete_forward", BLOODYRICHTEXT_COMMAND_DELETE_FORWARD},
        {"toggle_mark", BLOODYRICHTEXT_COMMAND_TOGGLE_MARK},
        {"set_link", BLOODYRICHTEXT_COMMAND_SET_LINK},
        {"insert_link", BLOODYRICHTEXT_COMMAND_INSERT_LINK},
        {"remove_link", BLOODYRICHTEXT_COMMAND_REMOVE_LINK},
        {"clear_formatting", BLOODYRICHTEXT_COMMAND_CLEAR_FORMATTING},
        {"split_block", BLOODYRICHTEXT_COMMAND_SPLIT_BLOCK},
        {"insert_break", BLOODYRICHTEXT_COMMAND_INSERT_BREAK},
        {"set_block_type", BLOODYRICHTEXT_COMMAND_SET_BLOCK_TYPE},
        {"insert_divider", BLOODYRICHTEXT_COMMAND_INSERT_DIVIDER},
        {"insert_paragraph", BLOODYRICHTEXT_COMMAND_INSERT_PARAGRAPH},
        {"indent", BLOODYRICHTEXT_COMMAND_INDENT},
        {"outdent", BLOODYRICHTEXT_COMMAND_OUTDENT},
        {"start_bullet_list", BLOODYRICHTEXT_COMMAND_START_BULLET_LIST},
        {"toggle_task", BLOODYRICHTEXT_COMMAND_TOGGLE_TASK},
        {NULL, 0}
    };
    uint32_t code = named(take(&line, ' '), commands);
    uint32_t param = (uint32_t)decimal(take(&line, ' '), UINT32_MAX);
    Field text = argument(line);
    if (refused) {
        Snapshot before = snapshot(h);
        int32_t result = bloodyrichtext_state_run(h, code, param, text.p, text.n);
        CHECK(blood_last_trap_code() == 0 && result != BLOODYRICHTEXT_OK);
        if (refused == BLOODYRICHTEXT_READ_ONLY) CHECK(result == BLOODYRICHTEXT_READ_ONLY);
        unchanged(h, before);
    } else {
        EXPECT(bloodyrichtext_state_run(h, code, param, text.p, text.n), BLOODYRICHTEXT_OK);
    }
}

static void expect_link(uint64_t h, int present, Field line) {
    uint64_t start = 0, end = 0;
    if (present) {
        start = decimal(take(&line, ' '), UINT64_MAX);
        end = decimal(take(&line, ' '), UINT64_MAX);
    } else {
        CHECK(!line.p);
    }
    Field dest = argument(line);
    Outputs out;
    memset(&out, 0xa5, sizeof out);
    EXPECT(bloodyrichtext_state_link(h, &out.place, &out.offset, &out.end, &out.other, &out.len), BLOODYRICHTEXT_OK);
    CHECK(out.place == (uint32_t)present && out.offset == start && out.end == end);
    CHECK(out.other == (uint32_t)(dest.p != NULL) && out.len == dest.n);
    if (!dest.p) {
        REFUSE(bloodyrichtext_state_link_destination(h, out.id, sizeof out.id, &out.len), NO_LINK);
        return;
    }
    CHECK(dest.n > 0);
    uint8_t *bytes = malloc(dest.n);
    CHECK(bytes);
    memset(bytes, 0xa5, dest.n);
    REFUSE(bloodyrichtext_state_link_destination(h, bytes, dest.n - 1, &out.len), BUFFER_TOO_SMALL);
    for (size_t i = 0; i < dest.n; ++i) CHECK(bytes[i] == 0xa5);
    EXPECT(bloodyrichtext_state_link_destination(h, bytes, dest.n, &out.len), BLOODYRICHTEXT_OK);
    CHECK(out.len == dest.n && memcmp(bytes, dest.p, dest.n) == 0);
    free(bytes);
}

static void document_step(uint64_t h, Field op, Field line) {
    int rejected = matches(op, "rejected");
    if (rejected) op = take(&line, ' ');
    int host = matches(op, "host");
    CHECK(host || matches(op, "replace"));
    uint32_t expected = 0, changed = 99;
    if (host && !rejected) {
        Field flag = take(&line, ' ');
        CHECK(matches(flag, "0") || matches(flag, "1"));
        expected = matches(flag, "1");
    }
    Field json = argument(line);
    CHECK(json.n);
    uint64_t offset = UINT64_MAX;
    if (rejected) {
        Snapshot before = snapshot(h);
        int32_t result = host ? bloodyrichtext_state_update(h, json.p, json.n, &offset, &changed)
                              : bloodyrichtext_state_replace(h, json.p, json.n, &offset);
        CHECK(blood_last_trap_code() == 0 && result != BLOODYRICHTEXT_OK);
        CHECK(offset <= json.n && changed == 99);
        unchanged(h, before);
    } else {
        if (host) {
            EXPECT(bloodyrichtext_state_update(h, json.p, json.n, &offset, &changed), BLOODYRICHTEXT_OK);
            CHECK(changed == expected);
        } else {
            EXPECT(bloodyrichtext_state_replace(h, json.p, json.n, &offset), BLOODYRICHTEXT_OK);
        }
        CHECK(offset == UINT64_MAX);
    }
}

#define LOSS_BYTES BLOODYRICHTEXT_LOSS_RECORD_BYTES
// The flavours come last, so that a read of a fourth one leaves the object and ASan sees it.
typedef struct { uint8_t losses[2][LOSS_BYTES]; Field part[3]; } Clip;
typedef struct { Field part[3]; uint32_t mask; } Offer;

static const Code flavours[] = {
    {"fragment", BLOODYRICHTEXT_FLAVOUR_FRAGMENT}, {"html", BLOODYRICHTEXT_FLAVOUR_HTML},
    {"text", BLOODYRICHTEXT_FLAVOUR_TEXT}, {NULL, 0}
};

static void expect_report(const uint8_t *bytes, Field expected) {
    static const char *names[] = {"script", "embed", "element", "table", "unsafe_url",
        "unknown_mark", "unknown_node", "unknown_block", "disabled_mark", "disabled_link",
        "disabled_block", "disabled_extension", "code_target"};
    char text[512];
    size_t used = 0;
    for (size_t i = 0; i < LOSS_BYTES / 4; ++i, bytes += 4) {
        uint32_t count = 0;
        for (unsigned j = 0; j < 4; ++j) count |= (uint32_t)bytes[j] << (8 * j);
        if (!count) continue;
        int n = snprintf(text + used, sizeof text - used, "%s%s=%" PRIu32, used ? "," : "", names[i], count);
        CHECK(n > 0 && (size_t)n < sizeof text - used);
        used += (size_t)n;
    }
    CHECK(matches(expected, used ? text : "-"));
}

static void no_clip(uint64_t h) {
    Outputs out;
    REFUSE(bloodyrichtext_state_clip(h, 4, NULL, 0, &out.len), NO_CLIP);
    REFUSE(bloodyrichtext_state_clip_losses(h, out.losses, LOSS_BYTES, out.html_losses, LOSS_BYTES), NO_CLIP);
}

static void release_clip(Clip *clip) {
    for (size_t i = 0; i < 3; ++i) free(clip->part[i].p);
    *clip = (Clip){0};
}

static void clear_offer(Offer *offer) {
    for (size_t i = 0; i < 3; ++i) free(offer->part[i].p);
    *offer = (Offer){0};
}

static void offer_bytes(Offer *offer, unsigned i, Field value) {
    free(offer->part[i].p);
    uint8_t *p = value.n ? malloc(value.n) : NULL;
    if (value.n) {
        CHECK(p);
        memcpy(p, value.p, value.n);
    }
    offer->part[i] = (Field){p, value.n};
    offer->mask |= 1u << i;
}

static void expect_bytes(Field actual, Field expected) {
    CHECK(actual.n == expected.n && (!actual.n || !memcmp(actual.p, expected.p, actual.n)));
}

// A null losses pointer selects the clip reader. Both readers must write
// nothing at one byte short, and accept a null slice for an empty flavour.
static Field read_flavour(uint64_t h, uint32_t kind, uint64_t n, uint8_t *losses) {
    CHECK(n <= SIZE_MAX);
    uint8_t *p = n ? malloc(n) : NULL;
    Outputs out;
    if (n) {
        CHECK(p);
        memset(p, 0xa5, n);
        if (losses) {
            REFUSE(bloodyrichtext_state_export(h, kind, p, n - 1, &out.len, out.losses, LOSS_BYTES), BUFFER_TOO_SMALL);
        } else {
            REFUSE(bloodyrichtext_state_clip(h, kind, p, n - 1, &out.len), BUFFER_TOO_SMALL);
        }
        for (size_t i = 0; i < n; ++i) CHECK(p[i] == 0xa5);
    }
    out.len = UINT64_MAX;
    if (losses) {
        EXPECT(bloodyrichtext_state_export(h, kind, p, n, &out.len, losses, LOSS_BYTES), BLOODYRICHTEXT_OK);
    } else {
        EXPECT(bloodyrichtext_state_clip(h, kind, p, n, &out.len), BLOODYRICHTEXT_OK);
    }
    CHECK(out.len == n);
    return (Field){p, n};
}

static Clip read_clip(uint64_t h, const uint64_t lengths[3]) {
    Clip clip = {0};
    for (unsigned i = 0; i < 3; ++i) clip.part[i] = read_flavour(h, 1u << i, lengths[i], NULL);
    EXPECT(bloodyrichtext_state_clip_losses(h, clip.losses[0], LOSS_BYTES, clip.losses[1], LOSS_BYTES), BLOODYRICHTEXT_OK);
    return clip;
}

static Clip capture(uint64_t h, int cut, uint32_t expected) {
    uint64_t lengths[] = {UINT64_MAX, UINT64_MAX, UINT64_MAX};
    if (cut) {
        EXPECT(bloodyrichtext_state_cut(h, lengths, lengths + 1, lengths + 2), BLOODYRICHTEXT_OK);
    } else {
        uint32_t present = UINT32_MAX;
        EXPECT(bloodyrichtext_state_copy(h, &present, lengths, lengths + 1, lengths + 2), BLOODYRICHTEXT_OK);
        CHECK(present == expected);
    }
    if (!expected) {
        CHECK(!lengths[0] && !lengths[1] && !lengths[2]);
        no_clip(h);
        return (Clip){0};
    }
    CHECK(lengths[0]);
    return read_clip(h, lengths);
}

static void intact(uint64_t h, const Clip *clip) {
    uint64_t lengths[3];
    for (size_t i = 0; i < 3; ++i) lengths[i] = clip->part[i].n;
    Clip again = read_clip(h, lengths);
    for (size_t i = 0; i < 3; ++i) expect_bytes(again.part[i], clip->part[i]);
    CHECK(!memcmp(again.losses, clip->losses, sizeof again.losses));
    release_clip(&again);
}

// At least two checks fail in each call here, and the one documented first must answer. An
// oversized offer must not change the answer for a bad handle or for the session's state.
static void check_refusal_order(void) {
    Outputs out;
    static const uint8_t text[] = "{\"format\":\"bloodyrichtext\",\"version\":1,\"blocks\":"
                                  "[{\"id\":\"p\",\"kind\":\"paragraph\",\"content\":[{\"text\":\"Hi\"}]}]}";
    uint64_t doc = 0, offset = 72;
    EXPECT(bloodyrichtext_load(TEXT(text), &doc, &offset), BLOODYRICHTEXT_OK);
    const uint64_t freed = open_state(TEXT(text)), h = open_state(TEXT(text));
    EXPECT(bloodyrichtext_state_free(freed), BLOODYRICHTEXT_OK);
    const size_t n = 16777217;
    uint8_t *large = malloc(n);
    CHECK(large);
    memset(large, 'x', n);
    uint8_t deep[257 * 5 + 1];
    for (size_t i = 0; i < 257; ++i) memcpy(deep + 5 * i, "<div>", 5);
    large[0] = deep[sizeof deep - 1] = 0xff;
    // The first and the last page also fail the reader's next check.
    const struct { const uint8_t *p; size_t n; int32_t status; } pages[] = {
        {large, n, BLOODYRICHTEXT_HTML_TOO_LARGE}, {large, 1, BLOODYRICHTEXT_HTML_NOT_UTF8},
        {deep, sizeof deep - 1, BLOODYRICHTEXT_HTML_TOO_DEEP}, {deep, sizeof deep, BLOODYRICHTEXT_HTML_NOT_UTF8}
    };
#define PASTE_HTML(h) bloodyrichtext_state_paste(h, 2, NULL, 0, large, n, NULL, 0, &out.place, out.losses, 52)
#define PASTE_TEXT(h) bloodyrichtext_state_paste(h, 4, NULL, 0, NULL, 0, large, n, &out.place, out.losses, 52)
#define PASTE_SHORT(h, mask) bloodyrichtext_state_paste(h, mask, NULL, 0, NULL, 0, TEXT("x"), &out.place, out.losses, 51)
#define REFUSE_STATUS(call, expected) do { \
    memset(&out, 0xa5, sizeof out); \
    EXPECT(call, expected); \
    untouched(&out); \
} while (0)
    // No clip yet. The selector and the record size precede the slot, the capacity follows it.
    REFUSE(bloodyrichtext_state_clip(h, 0, NULL, 0, &out.len), INVALID_FLAVOUR);
    REFUSE(bloodyrichtext_state_clip_losses(h, out.losses, 51, out.html_losses, 52), BUFFER_TOO_SMALL);
    REFUSE(bloodyrichtext_state_clip_losses(h, out.losses, 52, out.html_losses, 51), BUFFER_TOO_SMALL);
    no_clip(h);
    EXPECT(bloodyrichtext_state_select_all(h, &out.place), BLOODYRICHTEXT_OK);
    Clip clip = capture(h, 0, 1);
    const uint64_t bad[] = {0, freed, doc};
    for (size_t i = 0; i < 3; ++i) {
        for (size_t j = 0; j < sizeof pages / sizeof *pages; ++j) {
            REFUSE(bloodyrichtext_state_import_html(bad[i], pages[j].p, pages[j].n, out.losses, 51), BUFFER_TOO_SMALL);
            REFUSE_STATUS(bloodyrichtext_state_import_html(bad[i], pages[j].p, pages[j].n, out.losses, 52), pages[j].status);
        }
        REFUSE(PASTE_HTML(bad[i]), INVALID_HANDLE);
        REFUSE(PASTE_TEXT(bad[i]), INVALID_HANDLE);
        REFUSE(PASTE_SHORT(bad[i], 8), INVALID_FLAVOUR);
        REFUSE(PASTE_SHORT(bad[i], 3), INVALID_ARGUMENT);
        REFUSE(PASTE_SHORT(bad[i], 4), BUFFER_TOO_SMALL);
        REFUSE(bloodyrichtext_state_clip(bad[i], 0, NULL, 0, &out.len), INVALID_FLAVOUR);
        REFUSE(bloodyrichtext_state_clip(bad[i], 4, NULL, 0, &out.len), INVALID_HANDLE);
        REFUSE(bloodyrichtext_state_clip_losses(bad[i], out.losses, 51, out.html_losses, 52), BUFFER_TOO_SMALL);
        REFUSE(bloodyrichtext_state_clip_losses(bad[i], out.losses, 52, out.html_losses, 51), BUFFER_TOO_SMALL);
        REFUSE(bloodyrichtext_state_export_length(bad[i], 1, &out.len), INVALID_FLAVOUR);
        REFUSE(bloodyrichtext_state_export(bad[i], 1, NULL, 0, &out.len, out.losses, 51), INVALID_FLAVOUR);
        REFUSE(bloodyrichtext_state_export(bad[i], 2, NULL, 0, &out.len, out.losses, 51), BUFFER_TOO_SMALL);
        REFUSE(bloodyrichtext_state_export(bad[i], 2, NULL, 0, &out.len, out.losses, 52), INVALID_HANDLE);
    }
    // Each state follows from the one before. The last is read-only without a selection.
    const int32_t states[] = {BLOODYRICHTEXT_READ_ONLY, BLOODYRICHTEXT_COMMAND_COMPOSING,
                              BLOODYRICHTEXT_COMMAND_NO_SELECTION, BLOODYRICHTEXT_READ_ONLY};
    for (size_t i = 0; i < 4; ++i) {
        if (i == 1) {
            EXPECT(bloodyrichtext_state_set_read_only(h, 0), BLOODYRICHTEXT_OK);
            EXPECT(bloodyrichtext_state_begin_composition(h), BLOODYRICHTEXT_OK);
        } else if (i == 2) {
            EXPECT(bloodyrichtext_state_cancel_composition(h, &out.place), BLOODYRICHTEXT_OK);
            EXPECT(bloodyrichtext_state_deselect(h), BLOODYRICHTEXT_OK);
        } else {
            EXPECT(bloodyrichtext_state_set_read_only(h, 1), BLOODYRICHTEXT_OK);
        }
        Snapshot before = snapshot(h);
        REFUSE_STATUS(PASTE_HTML(h), states[i]);
        REFUSE_STATUS(PASTE_TEXT(h), states[i]);
        REFUSE(PASTE_SHORT(h, 4), BUFFER_TOO_SMALL);
        REFUSE_STATUS(bloodyrichtext_state_cut(h, &out.len, &out.offset, &out.end), states[i]);
        unchanged(h, before);
        uint32_t composing = 99;
        EXPECT(bloodyrichtext_state_composing(h, &composing), BLOODYRICHTEXT_OK);
        CHECK(composing == (i == 1));
        intact(h, &clip);
    }
#undef PASTE_HTML
#undef PASTE_TEXT
#undef PASTE_SHORT
#undef REFUSE_STATUS
    release_clip(&clip);
    free(large);
    EXPECT(bloodyrichtext_state_free(h), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_free(doc), BLOODYRICHTEXT_OK);
}

static void check_interchange(void) {
    // A numeric policy cannot disable an extension by name. Include all four
    // bytes so that a read of only the low byte cannot pass.
    const uint8_t record[LOSS_BYTES] = {[44] = 1, [45] = 2, [46] = 3, [47] = 4};
    uint8_t spelling[] = "disabled_extension=67305985";
    expect_report(record, (Field){spelling, sizeof spelling - 1});
    Offer offer = {0};
    offer_bytes(&offer, 2, (Field){0});
    CHECK(offer.mask == 4 && !offer.part[2].p && !offer.part[2].n);
    clear_offer(&offer);
    CHECK(!offer.mask);
    check_refusal_order();
    Outputs out;
    uint64_t h = open_state(TEXT("{\"format\":\"bloodyrichtext\",\"version\":1,\"blocks\":[{\"id\":\"a\",\"kind\":\"divider\"},"
                                 "{\"id\":\"p\",\"kind\":\"paragraph\"},{\"id\":\"b\",\"kind\":\"divider\"}]}"));
    no_clip(h);
    EXPECT(bloodyrichtext_state_select(h, TEXT("a"), 3, 0, TEXT("b"), 2, 0), BLOODYRICHTEXT_OK);
    Clip empty = capture(h, 0, 1);
    CHECK(!empty.part[2].n);
    CHECK(!empty.part[2].p);
    release_clip(&empty);
    for (size_t i = 0; i < 3; ++i) CHECK(!empty.part[i].p && !empty.part[i].n);
    EXPECT(bloodyrichtext_state_select(h, TEXT("p"), 1, 0, TEXT("p"), 1, 0), BLOODYRICHTEXT_OK);
    Clip absent = capture(h, 0, 0);
    for (size_t i = 0; i < 3; ++i) CHECK(!absent.part[i].p && !absent.part[i].n);
    EXPECT(bloodyrichtext_state_select_all(h, &out.place), BLOODYRICHTEXT_OK);
    Clip clip = capture(h, 0, 1);
    EXPECT(bloodyrichtext_state_set_read_only(h, 1), BLOODYRICHTEXT_OK);
    Snapshot before = snapshot(h);
    REFUSE(bloodyrichtext_state_cut(h, &out.len, &out.offset, &out.end), READ_ONLY);
    unchanged(h, before);
    intact(h, &clip);
    EXPECT(bloodyrichtext_state_set_read_only(h, 0), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_state_select(h, TEXT("p"), 1, 0, TEXT("p"), 1, 0), BLOODYRICHTEXT_OK);
    before = snapshot(h);
    REFUSE(bloodyrichtext_state_cut(h, &out.len, &out.offset, &out.end), COMMAND_NOTHING_TO_CHANGE);
    const uint32_t invalid[] = {0, 1, 3, 8};
    for (size_t i = 0; i < sizeof invalid / sizeof *invalid; ++i) {
        uint32_t f = invalid[i];
        if (f != 1) REFUSE(bloodyrichtext_state_clip(h, f, out.id, 64, &out.len), INVALID_FLAVOUR);
        REFUSE(bloodyrichtext_state_export_length(h, f, &out.len), INVALID_FLAVOUR);
        REFUSE(bloodyrichtext_state_export(h, f, out.id, 64, &out.len, out.losses, 52), INVALID_FLAVOUR);
    }
    REFUSE(bloodyrichtext_state_clip_losses(h, out.losses, 51, out.html_losses, 52), BUFFER_TOO_SMALL);
    REFUSE(bloodyrichtext_state_clip_losses(h, out.losses, 52, out.html_losses, 51), BUFFER_TOO_SMALL);
    REFUSE(bloodyrichtext_state_export(h, 4, out.id, 64, &out.len, out.losses, 51), BUFFER_TOO_SMALL);
    REFUSE(bloodyrichtext_state_import_html(h, NULL, 0, out.losses, 51), BUFFER_TOO_SMALL);
    REFUSE(bloodyrichtext_state_paste(h, 0, NULL, 0, NULL, 0, NULL, 0, &out.place, out.losses, 51), BUFFER_TOO_SMALL);
    REFUSE(bloodyrichtext_state_paste(h, 8, NULL, 0, NULL, 0, NULL, 0, &out.place, out.losses, 52), INVALID_FLAVOUR);
    REFUSE(bloodyrichtext_state_paste(h, 6, TEXT("x"), NULL, 0, NULL, 0, &out.place, out.losses, 52), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_paste(h, 5, NULL, 0, TEXT("x"), NULL, 0, &out.place, out.losses, 52), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_paste(h, 3, NULL, 0, NULL, 0, TEXT("x"), &out.place, out.losses, 52), INVALID_ARGUMENT);
    REFUSE(bloodyrichtext_state_import_html(h, TEXT("\xff"), out.losses, 52), HTML_NOT_UTF8);
    REFUSE(bloodyrichtext_state_paste(h, 2, NULL, 0, TEXT("\xff"), NULL, 0, &out.place, out.losses, 52), COMMAND_NOTHING_TO_CHANGE);
    size_t limit = 16777216;
    uint8_t *large = malloc(limit + 1025);
    CHECK(large);
    // Whitespace at the HTML limit would fit the resulting document.
    memset(large, ' ', limit + 1025);
    REFUSE(bloodyrichtext_state_import_html(h, large, limit + 1, out.losses, 52), HTML_TOO_LARGE);
    REFUSE(bloodyrichtext_state_paste(h, 2, NULL, 0, large, limit + 1, NULL, 0, &out.place, out.losses, 52), PASTE_TOO_LARGE);
    REFUSE(bloodyrichtext_state_paste(h, 1, large, limit + 1025, NULL, 0, NULL, 0, &out.place, out.losses, 52), PASTE_TOO_LARGE);
    unchanged(h, before);
    intact(h, &clip);
    const char prefix[] = "{\"format\":\"bloodyrichtext\",\"version\":1,\"blocks\":[{\"id\":\"p\",\"kind\":\"paragraph\",\"content\":[{\"text\":\"";
    const char suffix[] = "\"}]}]}";
    memcpy(large, prefix, sizeof prefix - 1);
    memcpy(large + limit - sizeof suffix, suffix, sizeof suffix - 1);
    EXPECT(bloodyrichtext_state_replace(h, large, limit - 1, &out.offset), BLOODYRICHTEXT_OK);
    free(large);
    EXPECT(bloodyrichtext_state_select(h, TEXT("p"), 1, 0, TEXT("p"), 1, 0), BLOODYRICHTEXT_OK);
    before = snapshot(h);
    REFUSE(bloodyrichtext_state_paste(h, 4, NULL, 0, NULL, 0, TEXT("xx"), &out.place, out.losses, 52), PASTE_TOO_LARGE);
    unchanged(h, before);
    intact(h, &clip);
    release_clip(&clip);
    EXPECT(bloodyrichtext_state_clip_discard(h), BLOODYRICHTEXT_OK);
    no_clip(h);
    EXPECT(bloodyrichtext_state_clip_discard(h), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_state_free(h), BLOODYRICHTEXT_OK);
}

typedef struct {
    Clip clip;
    Offer offer;
    uint64_t handles[2], freed;
    unsigned current;
    Field original, local;
} Sessions;

static void switch_to(Sessions *sessions, unsigned index) {
    if (!sessions->handles[index]) {
        CHECK(index == 1 && !sessions->freed);
        EXPECT(bloodyrichtext_state_create(&sessions->handles[index]), BLOODYRICHTEXT_OK);
        CHECK(sessions->handles[index]);
    }
    sessions->current = index;
}

static const Code origins[] = {
    {"none", BLOODYRICHTEXT_ORIGIN_NONE}, {"command", BLOODYRICHTEXT_ORIGIN_COMMAND},
    {"transaction", BLOODYRICHTEXT_ORIGIN_TRANSACTION}, {"composition", BLOODYRICHTEXT_ORIGIN_COMPOSITION},
    {"undo", BLOODYRICHTEXT_ORIGIN_UNDO}, {"redo", BLOODYRICHTEXT_ORIGIN_REDO},
    {"host", BLOODYRICHTEXT_ORIGIN_HOST}, {NULL, 0}
};

static uint64_t number(Field *line) {
    return decimal(take(line, ' '), UINT64_MAX);
}

static uint32_t bit(Field *line) {
    Field flag = take(line, ' ');
    CHECK(matches(flag, "0") || matches(flag, "1"));
    return matches(flag, "1");
}

typedef struct {
    uint64_t epoch, revision, base, count;
    uint32_t origin;
} Event;

static Event take_event(uint64_t h, uint64_t now, uint32_t expected) {
    Event e = {UINT64_MAX, UINT64_MAX, UINT64_MAX, UINT64_MAX, UINT32_MAX};
    uint32_t present = 99;
    EXPECT(bloodyrichtext_state_take_change(h, now, &present, &e.epoch, &e.revision, &e.base, &e.origin, &e.count),
           BLOODYRICHTEXT_OK);
    CHECK(present == expected);
    if (!present) {
        CHECK(e.epoch == UINT64_MAX && e.revision == UINT64_MAX && e.base == UINT64_MAX);
        CHECK(e.origin == UINT32_MAX && e.count == UINT64_MAX);
    }
    return e;
}

static void save_step(uint64_t h, Field op, Field line) {
    static const Code statuses[] = {
        {"confirmed", BLOODYRICHTEXT_STATUS_CONFIRMED}, {"edited", BLOODYRICHTEXT_STATUS_EDITED},
        {"pending", BLOODYRICHTEXT_STATUS_PENDING}, {"draft", BLOODYRICHTEXT_STATUS_LOCAL_DRAFT},
        {"failed", BLOODYRICHTEXT_STATUS_FAILED}, {"conflicted", BLOODYRICHTEXT_STATUS_CONFLICTED}, {NULL, 0}
    };
    static const Code failures[] = {
        {"none", BLOODYRICHTEXT_FAILURE_NONE}, {"error", BLOODYRICHTEXT_FAILURE_ERROR},
        {"timeout", BLOODYRICHTEXT_FAILURE_TIMEOUT}, {"interrupted", BLOODYRICHTEXT_FAILURE_INTERRUPTED}, {NULL, 0}
    };
    static const Code warnings[] = {
        {"none", BLOODYRICHTEXT_WARNING_NONE}, {"draft", BLOODYRICHTEXT_WARNING_DRAFT_ONLY},
        {"unsaved", BLOODYRICHTEXT_WARNING_UNSAVED}, {NULL, 0}
    };
    static const Code refusals[] = {
        {"pending", BLOODYRICHTEXT_SAVE_PENDING}, {"conflicted", BLOODYRICHTEXT_SAVE_CONFLICTED},
        {"notcurrent", BLOODYRICHTEXT_SAVE_NOT_CURRENT}, {"nothing", BLOODYRICHTEXT_SAVE_NOTHING_TO_SAVE}, {NULL, 0}
    };
    uint64_t epoch, revision, attempt;
    uint32_t value;
    if (matches(op, "change")) {
        uint64_t queued;
        EXPECT(bloodyrichtext_state_change(h, &epoch, &revision, &queued), BLOODYRICHTEXT_OK);
        CHECK(epoch == number(&line) && revision == number(&line) && queued == number(&line));
    } else if (matches(op, "event")) {
        Event e = take_event(h, number(&line), 1);
        CHECK(e.epoch == number(&line) && e.revision == number(&line) && e.base == number(&line));
        CHECK(e.origin == named(take(&line, ' '), origins) && e.count == number(&line));
    } else if (matches(op, "noevent")) {
        take_event(h, number(&line), 0);
    } else if (matches(op, "drain")) {
        uint64_t n = number(&line);
        uint64_t now = number(&line);
        Event previous = {0};
        for (uint64_t i = 0; i < n; ++i) {
            Event e = take_event(h, now, 1);
            CHECK(!i || (e.epoch == previous.epoch && e.base == previous.revision));
            previous = e;
        }
    } else if (matches(op, "status")) {
        uint32_t saving, failure, warning;
        EXPECT(bloodyrichtext_state_save_status(h, &saving, &failure, &warning, &attempt), BLOODYRICHTEXT_OK);
        CHECK(saving == named(take(&line, ' '), statuses));
        CHECK(failure == named(take(&line, ' '), failures));
        CHECK(warning == named(take(&line, ' '), warnings) && attempt == number(&line));
    } else if (matches(op, "timing")) {
        Field quiet = take(&line, ' ');
        if (matches(quiet, "off")) {
            EXPECT(bloodyrichtext_state_save_timing(h, 0, 0, 0, 0), BLOODYRICHTEXT_OK);
        } else {
            Field max = take(&line, ' ');
            uint32_t has = !matches(max, "-");
            uint64_t limit = has ? decimal(max, UINT64_MAX) : 0;
            EXPECT(bloodyrichtext_state_save_timing(h, 1, decimal(quiet, UINT64_MAX), has, limit), BLOODYRICHTEXT_OK);
        }
    } else if (matches(op, "due")) {
        uint32_t due, has;
        uint64_t deadline;
        EXPECT(bloodyrichtext_state_save_due(h, number(&line), &due, &has, &deadline), BLOODYRICHTEXT_OK);
        CHECK(due == bit(&line));
        Field at = take(&line, ' ');
        CHECK(has == (uint32_t)!matches(at, "-") && deadline == (has ? decimal(at, UINT64_MAX) : 0));
    } else if (matches(op, "save")) {
        uint64_t key;
        EXPECT(bloodyrichtext_state_save_begin(h, &attempt, &key, &epoch, &revision), BLOODYRICHTEXT_OK);
        CHECK(attempt == number(&line) && key == number(&line) && epoch == number(&line) && revision == number(&line));
    } else if (matches(op, "nosave")) {
        int32_t reason = (int32_t)named(take(&line, ' '), refusals);
        Snapshot before = snapshot(h);
        Outputs out;
        memset(&out, 0xa5, sizeof out);
        EXPECT(bloodyrichtext_state_save_begin(h, &out.len, &out.count, &out.offset, &out.end), reason);
        untouched(&out);
        unchanged(h, before);
    } else {
        CHECK(matches(op, "draft"));
        epoch = number(&line);
        revision = number(&line);
        FLAG(bloodyrichtext_state_save_draft(h, epoch, revision, &value), bit(&line));
    }
    CHECK(!line.p);
}

static Field token(Field *line) {
    Field field = take(line, ' ');
    CHECK(field.n);
    if (matches(field, "-")) return (Field){NULL, 0};
    if (matches(field, "\"\"")) field.n = 0;
    return field;
}

static Field *draft_slot(Sessions *sessions, Field name) {
    if (matches(name, "local")) return &sessions->local;
    CHECK(matches(name, "original"));
    return &sessions->original;
}

static Field draft_input(Sessions *sessions, Field name, uint8_t **owned) {
    static uint8_t plain[] = "{\"format\":\"bloodyrichtext\",\"version\":1,\"blocks\":[]}";
    static uint8_t future[] = "{\"format\":\"bloodyrichtext-draft\",\"version\":2}";
    if (matches(name, "plain")) return (Field){plain, sizeof plain - 1};
    if (matches(name, "future")) return (Field){future, sizeof future - 1};
    if (matches(name, "truncated")) return (Field){future, sizeof future - 2};
    if (matches(name, "large")) {
        size_t n = 16777216 + 8192 + 1;
        *owned = calloc(n, 1);
        CHECK(*owned);
        return (Field){*owned, n};
    }
    Field bytes = *draft_slot(sessions, name);
    CHECK(bytes.p);
    return bytes;
}

#define OPTIONAL(f) ((f).p != NULL), (f).p, (f).n

static void write_draft(uint64_t h, Field *slot, Field account, int32_t expected) {
    Outputs out;
    memset(&out, 0xa5, sizeof out);
    EXPECT(bloodyrichtext_state_draft_length(h, OPTIONAL(account), &out.len), expected);
    if (expected != BLOODYRICHTEXT_OK) {
        untouched(&out);
        EXPECT(bloodyrichtext_state_draft(h, OPTIONAL(account), out.id, sizeof out.id, &out.len), expected);
        untouched(&out);
        return;
    }
    CHECK(out.len > 0 && out.len <= SIZE_MAX);
    size_t n = (size_t)out.len;
    uint8_t *bytes = malloc(n);
    CHECK(bytes);
    memset(bytes, 0xa5, n);
    REFUSE(bloodyrichtext_state_draft(h, OPTIONAL(account), bytes, n - 1, &out.len), BUFFER_TOO_SMALL);
    for (size_t i = 0; i < n; ++i) CHECK(bytes[i] == 0xa5);
    EXPECT(bloodyrichtext_state_draft(h, OPTIONAL(account), bytes, n, &out.len), BLOODYRICHTEXT_OK);
    CHECK(out.len == n);
    free(slot->p);
    *slot = (Field){bytes, n};
}

static void persistence_step(Sessions *sessions, Field op, Field line, int32_t expected) {
    static const Code outcomes[] = {
        {"confirmed", BLOODYRICHTEXT_OUTCOME_CONFIRMED}, {"error", BLOODYRICHTEXT_OUTCOME_ERROR},
        {"timeout", BLOODYRICHTEXT_OUTCOME_TIMEOUT}, {"interrupted", BLOODYRICHTEXT_OUTCOME_INTERRUPTED},
        {"conflicted", BLOODYRICHTEXT_OUTCOME_CONFLICTED}, {NULL, 0}
    };
    static const Code verdicts[] = {
        {"current", BLOODYRICHTEXT_VERDICT_CURRENT}, {"stale", BLOODYRICHTEXT_VERDICT_STALE},
        {"foreign", BLOODYRICHTEXT_VERDICT_FOREIGN}, {NULL, 0}
    };
    const uint64_t h = sessions->handles[sessions->current];
    const int ok = expected == BLOODYRICHTEXT_OK;
    Outputs out;
    memset(&out, 0xa5, sizeof out);
    if (matches(op, "restart")) {
        Field mode = take(&line, ' ');
        CHECK(matches(mode, "saved") || matches(mode, "unsaved"));
        Field base = token(&line);
        uint64_t now = number(&line);
        EXPECT(bloodyrichtext_state_save_restart(h, matches(mode, "saved"), OPTIONAL(base), now), expected);
    } else if (matches(op, "finish")) {
        uint64_t attempt = number(&line);
        uint32_t outcome = named(take(&line, ' '), outcomes);
        Field rev = {0};
        if (!ok || outcome == BLOODYRICHTEXT_OUTCOME_CONFIRMED) rev = token(&line);
        EXPECT(bloodyrichtext_state_save_finish(h, attempt, outcome, rev.p, rev.n, &out.place), expected);
        if (ok) CHECK(out.place == bit(&line));
    } else if (matches(op, "copy")) {
        uint64_t epoch = number(&line);
        uint64_t revision = number(&line);
        Field rev = token(&line);
        EXPECT(bloodyrichtext_state_save_copy(h, epoch, revision, rev.p, rev.n, &out.place), expected);
        if (ok) CHECK(out.place == bit(&line));
    } else if (matches(op, "rebase")) {
        Field rev = token(&line);
        EXPECT(bloodyrichtext_state_save_rebase(h, rev.p, rev.n, &out.place), expected);
        if (ok) CHECK(out.place == bit(&line));
    } else if (matches(op, "draftwrite")) {
        Field *slot = draft_slot(sessions, take(&line, ' '));
        write_draft(h, slot, token(&line), expected);
    } else if (matches(op, "draftcheck") || matches(op, "draftrestore")) {
        uint8_t *owned = NULL;
        Field record = draft_input(sessions, take(&line, ' '), &owned);
        if (matches(op, "draftcheck")) {
            Field account = token(&line);
            Field name = token(&line);
            Field rev = token(&line);
            EXPECT(bloodyrichtext_draft_check(record.p, record.n, OPTIONAL(account), OPTIONAL(name),
                                             OPTIONAL(rev), &out.place), expected);
            if (ok) CHECK(out.place == named(take(&line, ' '), verdicts));
        } else {
            uint64_t now = number(&line);
            EXPECT(bloodyrichtext_state_draft_restore(h, record.p, record.n, now), expected);
        }
        free(owned);
    } else {
        CHECK(expected == BLOODYRICHTEXT_READ_ONLY);
        if (matches(op, "run")) {
            command(h, line, BLOODYRICHTEXT_READ_ONLY);
            return;
        } else if (matches(op, "host")) {
            Field json = argument(line);
            EXPECT(bloodyrichtext_state_update(h, json.p, json.n, &out.len, &out.place), expected);
            line = (Field){0};
        } else if (matches(op, "begin")) {
            EXPECT(bloodyrichtext_state_begin_composition(h), expected);
        } else if (matches(op, "undo")) {
            EXPECT(bloodyrichtext_state_undo(h, &out.place), expected);
        } else {
            CHECK(matches(op, "redo"));
            EXPECT(bloodyrichtext_state_redo(h, &out.place), expected);
        }
    }
    if (!ok) untouched(&out);
    CHECK(!line.p);
}

static void exchange(Sessions *sessions, Field op, Field line, int32_t expected) {
    uint64_t h = sessions->handles[sessions->current];
    Clip *clip = &sessions->clip;
    Offer *offer = &sessions->offer;
    Outputs out;
    memset(&out, 0xa5, sizeof out);
    if (matches(op, "cut") && expected != BLOODYRICHTEXT_OK) {
        CHECK(!line.p);
        EXPECT(bloodyrichtext_state_cut(h, &out.len, &out.offset, &out.end), expected);
        untouched(&out);
        no_clip(h);
    } else if (matches(op, "paste")) {
        Field *f = offer->part;
        EXPECT(bloodyrichtext_state_paste(h, offer->mask, f[0].p, f[0].n, f[1].p, f[1].n, f[2].p, f[2].n,
                                        &out.place, out.losses, LOSS_BYTES), expected);
        clear_offer(offer);
        if (expected != BLOODYRICHTEXT_OK) {
            CHECK(!line.p);
            untouched(&out);
        } else {
            CHECK(named(take(&line, ' '), flavours) == out.place);
            expect_report(out.losses, take(&line, ' '));
            CHECK(!line.p);
        }
    } else if (matches(op, "import")) {
        Field report = {0};
        if (expected == BLOODYRICHTEXT_OK) report = take(&line, ' ');
        Field html = argument(line);
        EXPECT(bloodyrichtext_state_import_html(h, html.p, html.n, out.losses, LOSS_BYTES), expected);
        if (expected == BLOODYRICHTEXT_OK) expect_report(out.losses, report);
        else untouched(&out);
    } else if (matches(op, "copy") || matches(op, "cut")) {
        int cut = matches(op, "cut");
        uint32_t present = cut ? 1 : bit(&line);
        CHECK(!line.p);
        Snapshot before = {0};
        if (!cut) before = snapshot(h);
        release_clip(clip);
        *clip = capture(h, cut, present);
        EXPECT(bloodyrichtext_state_clip_discard(h), BLOODYRICHTEXT_OK);
        no_clip(h);
        if (!cut) unchanged(h, before);
    } else if (matches(op, "unclip")) {
        CHECK(!line.p);
        release_clip(clip);
        EXPECT(bloodyrichtext_state_clip_discard(h), BLOODYRICHTEXT_OK);
        no_clip(h);
    } else if (matches(op, "cliplosses")) {
        CHECK(clip->part[0].p);
        for (int i = 0; i < 2; ++i) expect_report(clip->losses[i], take(&line, ' '));
        CHECK(!line.p);
    } else if (matches(op, "offer") && line.p && matches(line, "clip")) {
        CHECK(clip->part[0].p);
        for (unsigned i = 0; i < 3; ++i) offer_bytes(offer, i, clip->part[i]);
    } else {
        uint32_t kind = named(take(&line, ' '), flavours);
        unsigned i = kind == 4 ? 2 : kind - 1;
        if (matches(op, "offer")) offer_bytes(offer, i, argument(line));
        else if (matches(op, "clip")) {
            if (!clip->part[0].p) no_clip(h);
            CHECK(clip->part[0].p);
            expect_bytes(clip->part[i], argument(line));
        } else {
            CHECK(matches(op, "export"));
            Snapshot before = snapshot(h);
            Field report = take(&line, ' ');
            EXPECT(bloodyrichtext_state_export_length(h, kind, &out.len), BLOODYRICHTEXT_OK);
            Field result = read_flavour(h, kind, out.len, out.losses);
            expect_bytes(result, argument(line));
            expect_report(out.losses, report);
            free(result.p);
            unchanged(h, before);
        }
    }
}

static void step(Sessions *sessions, Field line) {
    uint64_t h = sessions->handles[sessions->current];
    static const Code units[] = {
        {"cluster", BLOODYRICHTEXT_MOTION_CLUSTER}, {"word", BLOODYRICHTEXT_MOTION_WORD},
        {"line", BLOODYRICHTEXT_MOTION_LINE}, {"block", BLOODYRICHTEXT_MOTION_BLOCK},
        {"document", BLOODYRICHTEXT_MOTION_DOCUMENT}, {NULL, 0}
    };
    static const Code ways[] = {
        {"backward", BLOODYRICHTEXT_WAY_BACKWARD}, {"forward", BLOODYRICHTEXT_WAY_FORWARD}, {NULL, 0}
    };
    uint32_t changed;
    Field op = take(&line, ' ');
    if (matches(op, "session")) {
        CHECK(line.p && (matches(line, "a") || matches(line, "b")));
        switch_to(sessions, matches(line, "b"));
    } else if (matches(op, "create")) {
        CHECK(line.p && matches(line, "b") && sessions->freed && !sessions->handles[1]);
        sessions->freed = 0;
        switch_to(sessions, 1);
    } else if (matches(op, "free")) {
        CHECK(!line.p && !sessions->freed);
        EXPECT(bloodyrichtext_state_free(h), BLOODYRICHTEXT_OK);
        sessions->handles[sessions->current] = 0;
        switch_to(sessions, 1 - sessions->current);
        sessions->freed = h;
    } else if (matches(op, "gone")) {
        Outputs out;
        CHECK(!line.p && sessions->freed);
        REFUSE(bloodyrichtext_state_save_length(sessions->freed, &out.len), INVALID_HANDLE);
        REFUSE(bloodyrichtext_state_run(sessions->freed, 4, 0, NULL, 0), INVALID_HANDLE);
    } else if (matches(op, "saved")) {
        Field json = argument(line);
        Snapshot s = snapshot(h);
        CHECK(s.len == json.n && memcmp(s.json, json.p, json.n) == 0);
        free(s.json);
    } else if (matches(op, "host") || matches(op, "replace") || matches(op, "rejected")) {
        document_step(h, op, line);
    } else if (matches(op, "docid") || matches(op, "docids")) {
        Field name = argument(line);
        CHECK(!name.p || (name.n && name.n <= 256));
        if (matches(op, "docid")) {
            EXPECT(bloodyrichtext_state_set_document_id(h, name.p != NULL, name.p, name.n), BLOODYRICHTEXT_OK);
        } else {
            expect_name(bloodyrichtext_state_document_id, h, name.p, name.n);
        }
    } else if (matches(op, "reject")) {
        int32_t expected = (int32_t)decimal(take(&line, ' '), INT32_MAX);
        CHECK(expected > BLOODYRICHTEXT_OK);
        Field verb = take(&line, ' ');
        Snapshot before = snapshot(h);
        if (matches(verb, "cut") || matches(verb, "paste") || matches(verb, "import")) {
            exchange(sessions, verb, line, expected);
        } else persistence_step(sessions, verb, line, expected);
        unchanged(h, before);
    } else if ((matches(op, "copy") && line.p && !memchr(line.p, ' ', line.n)) ||
               matches(op, "cut") || matches(op, "clip") || matches(op, "cliplosses") || matches(op, "unclip") ||
               matches(op, "offer") || matches(op, "paste") || matches(op, "import") || matches(op, "export")) {
        exchange(sessions, op, line, BLOODYRICHTEXT_OK);
    } else if (matches(op, "restart") || matches(op, "finish") || matches(op, "rebase") || matches(op, "copy") ||
               matches(op, "draftwrite") || matches(op, "draftcheck") || matches(op, "draftrestore")) {
        persistence_step(sessions, op, line, BLOODYRICHTEXT_OK);
    } else if (matches(op, "base")) {
        Field base = token(&line);
        CHECK(!line.p && (!base.p || base.n));
        expect_name(bloodyrichtext_state_save_base, h, base.p, base.n);
    } else if (matches(op, "undraft")) {
        CHECK(!line.p);
        EXPECT(bloodyrichtext_state_save_draft_discard(h), BLOODYRICHTEXT_OK);
    } else if (matches(op, "readonly") || matches(op, "composing")) {
        uint32_t expected = bit(&line);
        uint32_t value;
        CHECK(!line.p);
        if (matches(op, "readonly")) {
            EXPECT(bloodyrichtext_state_set_read_only(h, expected), BLOODYRICHTEXT_OK);
            FLAG(bloodyrichtext_state_read_only(h, &value), expected);
        } else {
            FLAG(bloodyrichtext_state_composing(h, &value), expected);
        }
    } else if (matches(op, "revision")) {
        uint64_t expected = decimal(take(&line, ' '), UINT64_MAX), revision;
        uint32_t origin = named(take(&line, ' '), origins), actual;
        CHECK(!line.p);
        EXPECT(bloodyrichtext_state_revision(h, &revision, &actual), BLOODYRICHTEXT_OK);
        CHECK(revision == expected && actual == origin);
    } else if (matches(op, "policy") || matches(op, "policies")) {
        uint32_t disabled = (uint32_t)decimal(take(&line, ' '), UINT32_MAX);
        uint32_t hidden = (uint32_t)decimal(take(&line, ' '), UINT32_MAX);
        CHECK(!line.p);
        if (matches(op, "policy")) {
            EXPECT(bloodyrichtext_state_set_policy(h, disabled, hidden), BLOODYRICHTEXT_OK);
        } else {
            uint32_t d, v;
            EXPECT(bloodyrichtext_state_policy(h, &d, &v), BLOODYRICHTEXT_OK);
            CHECK(d == disabled && v == hidden);
        }
    } else if (matches(op, "link") || matches(op, "nolink")) {
        expect_link(h, matches(op, "link"), line);
    } else if (matches(op, "seed")) {
        Field prefix = take(&line, ' ');
        CHECK(!line.p);
        EXPECT(bloodyrichtext_state_seed_block_ids(h, prefix.p, prefix.n), BLOODYRICHTEXT_OK);
    } else if (matches(op, "select") || matches(op, "expect")) {
        Position a = position(&line);
        Position b = position(&line);
        CHECK(!line.p);
        if (matches(op, "select")) {
            EXPECT(bloodyrichtext_state_select(h, a.id.p, a.id.n, a.place, a.offset,
                                               b.id.p, b.id.n, b.place, b.offset), BLOODYRICHTEXT_OK);
        } else {
            expect_end(h, 1, a.id.p, a.id.n, a.place, a.offset);
            expect_end(h, 2, b.id.p, b.id.n, b.place, b.offset);
        }
    } else if (matches(op, "move")) {
        uint32_t unit = named(take(&line, ' '), units);
        uint32_t way = named(take(&line, ' '), ways);
        Field extend = take(&line, ' ');
        CHECK(!line.p && (matches(extend, "0") || matches(extend, "1")));
        EXPECT(bloodyrichtext_state_move(h, unit, way, matches(extend, "1"), &changed), BLOODYRICHTEXT_OK);
    } else if (matches(op, "run") || matches(op, "refused")) {
        command(h, line, matches(op, "refused"));
    } else if (matches(op, "update")) {
        Field text = argument(line);
        EXPECT(bloodyrichtext_state_update_composition(h, text.p, text.n), BLOODYRICHTEXT_OK);
    } else if (line.p) {
        save_step(h, op, line);
    } else {
        if (matches(op, "deselect")) EXPECT(bloodyrichtext_state_deselect(h), BLOODYRICHTEXT_OK);
        else if (matches(op, "all")) EXPECT(bloodyrichtext_state_select_all(h, &changed), BLOODYRICHTEXT_OK);
        else if (matches(op, "begin")) EXPECT(bloodyrichtext_state_begin_composition(h), BLOODYRICHTEXT_OK);
        else if (matches(op, "commit")) EXPECT(bloodyrichtext_state_commit_composition(h, &changed), BLOODYRICHTEXT_OK);
        else if (matches(op, "cancel")) EXPECT(bloodyrichtext_state_cancel_composition(h, &changed), BLOODYRICHTEXT_OK);
        else if (matches(op, "undo")) EXPECT(bloodyrichtext_state_undo(h, &changed), BLOODYRICHTEXT_OK);
        else if (matches(op, "redo")) EXPECT(bloodyrichtext_state_redo(h, &changed), BLOODYRICHTEXT_OK);
        else {
            CHECK(matches(op, "close"));
            EXPECT(bloodyrichtext_state_close_history_group(h), BLOODYRICHTEXT_OK);
        }
    }
}

static void check_editing(const char *path, const char *script, const char *expected, uint64_t stale) {
    size_t n;
    uint8_t *input = read_file(path, &n);
    Sessions sessions = {.handles = {open_state(input, n), 0}};
    free(input);
    bad_state(stale);
    uint8_t *source = read_file(script, &n);
    Field lines = {source, n};
    while (lines.n) {
        ++script_line;
        Field line = take(&lines, '\n');
        if (line.n && line.p[line.n - 1] == '\r') --line.n;
        if (line.n && line.p[0] != '#') step(&sessions, line);
    }
    script_line = 0;
    release_clip(&sessions.clip);
    clear_offer(&sessions.offer);
    free(sessions.original.p);
    free(sessions.local.p);
    free(source);
    uint8_t *want = read_file(expected, &n);
    CHECK(sessions.handles[0]);
    Snapshot final = snapshot(sessions.handles[0]);
    CHECK(final.len == n && memcmp(final.json, want, n) == 0);
    free(final.json);
    free(want);
    for (unsigned i = 0; i < 2; ++i) {
        if (sessions.handles[i]) EXPECT(bloodyrichtext_state_free(sessions.handles[i]), BLOODYRICHTEXT_OK);
    }
}

// Mistakes from SCRIPTED on only show in the script, the others only in the checks.
static void check_bridge(char **argv, uint64_t freed) {
    if (!fault || fault >= SCRIPTED) check_editing(argv[5], argv[6], argv[7], freed);
    if (fault < SCRIPTED) {
        bad_state(0);
        check_interchange();
    }
}

int main(int argc, char **argv) {
#ifdef FAULTY_BRIDGE
    // The eighth argument is the mistake, or 0 for none.
    CHECK(argc == 9);
    fault = atoi(argv[8]);
    EXPECT(blood_thread_enter(), 0);
    check_bridge(argv, 0);
    leave_thread();
    return 0;
#endif
    CHECK(argc == 8);
    EXPECT(blood_thread_enter(), 0);
    uint32_t version = 0;
    EXPECT(bloodyrichtext_abi_version(&version), BLOODYRICHTEXT_OK);
    CHECK(version == 7);
    reject("{\"é\":", BLOODYRICHTEXT_DECODE_MALFORMED_JSON, 6);
    reject("\xff", BLOODYRICHTEXT_DECODE_MALFORMED_JSON, 0);
    reject("{\"version\":2,\"format\":\"bloodyrichtext\"}", BLOODYRICHTEXT_DECODE_NEWER_VERSION, 11);
    reject("{\"version\":0,\"format\":\"bloodyrichtext\"}", BLOODYRICHTEXT_DECODE_OLDER_VERSION, 11);

    EXPECT(bloodyrichtext_free(0), BLOODYRICHTEXT_INVALID_HANDLE);
    EXPECT(bloodyrichtext_free(UINT64_MAX), BLOODYRICHTEXT_INVALID_HANDLE);

    size_t len;
    uint8_t *input = read_file(argv[1], &len);
    uint64_t h = 0, offset = 72;
    EXPECT(bloodyrichtext_load(input, len, &h, &offset), BLOODYRICHTEXT_OK);
    uint64_t session = open_state(input, len);
    free(input);
    CHECK(h != 0 && offset == 72);
    bad_state(h);
    bad_document(session);
    const offset_call reads[] = {bloodyrichtext_host_offset, bloodyrichtext_byte_offset, bloodyrichtext_cluster_boundary};
    for (size_t i = 0; i < 3; ++i) {
        uint64_t answer, at = i == 1 ? 6 : 9;
        uint32_t code = i == 2 ? BLOODYRICHTEXT_DIRECTION_NEXT : BLOODYRICHTEXT_UNIT_UTF16;
        EXPECT(reads[i](h, 0, at, code, &answer), BLOODYRICHTEXT_OK);
        check_offset(reads[i], session, 0, at, code, BLOODYRICHTEXT_OK, answer);
        check_offset(reads[i], session, 0, i == 1 ? 5 : 4, code, BLOODYRICHTEXT_EDIT_NOT_SCALAR_BOUNDARY, 0);
    }
    check_session(session);
    EXPECT(bloodyrichtext_state_free(session), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_insert_text(h, 0, 5, NULL, 0), BLOODYRICHTEXT_OK);
    EXPECT(bloodyrichtext_insert_text(h, 0, 4, NULL, 0), BLOODYRICHTEXT_EDIT_NOT_SCALAR_BOUNDARY);
    EXPECT(bloodyrichtext_add_mark(h, 4, 0, 1, BLOODYRICHTEXT_MARK_BOLD), BLOODYRICHTEXT_EDIT_BLOCK_OUT_OF_RANGE);
    EXPECT(bloodyrichtext_remove_mark(h, 0, 0, 1, 6), BLOODYRICHTEXT_INVALID_MARK);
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
    check_clusters(argv[3], argv[4]);
    check_bridge(argv, session);
    leave_thread();
    return 0;
}
