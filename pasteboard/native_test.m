// clang -std=c23 -fobjc-arc -framework AppKit -framework Foundation pasteboard/native_test.m -o /tmp/br-board-test
#import <AppKit/AppKit.h>
#include <assert.h>

static NSPasteboard *testBoard;
#define BRT_BOARD testBoard
#include "pasteboard.m"

int main(void) {
    @autoreleasepool {
        testBoard = [NSPasteboard pasteboardWithUniqueName];
        assert(testBoard);
        @try {
            [testBoard clearContents];
            int64_t start = brt_pasteboard_version();
            assert(start >= 0);
            assert(brt_pasteboard_read(start, 2, NULL, 0) == missing);
            uint8_t f[] = {1, 0, 4, 255}, h[] = {'<', 'p', '>'}, t[] = {'A', 0, 'Z'};
            assert(brt_pasteboard_publish(f, sizeof f, h, sizeof h, t, sizeof t));
            int64_t version = brt_pasteboard_version();
            assert(version != start && version == testBoard.changeCount);
            assert(brt_pasteboard_read(start, 2, NULL, 0) == changed);
            assert(testBoard.pasteboardItems.count == 1);
            NSPasteboardItem *item = testBoard.pasteboardItems.firstObject;
            NSArray *types = @[@"org.bloodyrichtext.fragment", @"public.html", @"public.utf8-plain-text"];
            NSArray *values = @[[NSData dataWithBytes:f length:sizeof f],
                                [NSData dataWithBytes:h length:sizeof h],
                                [NSData dataWithBytes:t length:sizeof t]];
            for (uint32_t i = 0; i < 3; i++) {
                NSData *value = values[i];
                assert([[item dataForType:types[i]] isEqual:value]);
                assert(brt_pasteboard_read(version, i, NULL, 0) == (int64_t)value.length);
                uint8_t out[8] = {9};
                assert(brt_pasteboard_read(version, i, out, 1) == unavailable && out[0] == 9);
                assert(brt_pasteboard_read(version, i, out, value.length) == (int64_t)value.length);
                assert(!memcmp(out, value.bytes, value.length));
            }
            NSPasteboardItem *first = [NSPasteboardItem new], *second = [NSPasteboardItem new];
            assert([first setData:NSData.data forType:types[2]]);
            assert([second setData:values[1] forType:types[1]]);
            [testBoard clearContents];
            assert(([testBoard writeObjects:@[first, second]]));
            assert(brt_pasteboard_read(version, 2, t, sizeof t) == changed);
            version = brt_pasteboard_version();
            assert(brt_pasteboard_read(version, 1, NULL, 0) == missing);
            assert(brt_pasteboard_read(version, 2, NULL, 0) == 0);
        } @finally {
            [testBoard releaseGlobally];
            testBoard = nil;
        }
        assert(brt_pasteboard_version() < 0);
        assert(brt_pasteboard_read(0, 2, NULL, 0) == unavailable);
        assert(!brt_pasteboard_publish(NULL, 0, NULL, 0, NULL, 0));
    }
}
