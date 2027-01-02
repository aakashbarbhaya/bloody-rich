// clang -std=c23 -fobjc-arc -framework AppKit -framework Foundation pasteboard/native_test.m -o /tmp/br-board-test
#import <AppKit/AppKit.h>
#include <assert.h>

static NSPasteboard *testBoard;
#define BRT_BOARD testBoard
#include "pasteboard.m"

// Stand in for both the board and its first item. Change the generation
// at a specific getter, without depending on another process or timing.
@interface ReadProbe : NSObject
@property NSInteger changeCount;
@property NSUInteger requests;
@property BOOL changeOnItems, changeOnData, failItems, failClear, wrote, huge;
@property(copy) NSArray *types;
@property(copy) NSData *data;
@end

@implementation ReadProbe
- (NSArray *)pasteboardItems {
    self.requests++;
    if (self.changeOnItems) self.changeCount++;
    return self.failItems ? nil : @[self];
}
- (NSData *)dataForType:(NSString *)type {
    assert([self.types containsObject:type]);
    if (self.changeOnData) self.changeCount++;
    return self.huge ? (NSData *)(id)self : self.data;
}
- (NSUInteger)length { return (NSUInteger)INT64_MAX + 1; }
- (NSInteger)clearContents { return self.failClear ? -1 : ++self.changeCount; }
- (BOOL)writeObjects:(NSArray *)items {
    self.wrote = YES;
    return NO;
}
@end

static void checkFailures(void) {
    ReadProbe *probe = [ReadProbe new];
    testBoard = (NSPasteboard *)(id)probe;
    probe.changeCount = 5;
    assert(brt_pasteboard_read(4, 2, NULL, 0) == changed);
    assert(brt_pasteboard_read(-1, 2, NULL, 0) == unavailable);
    assert(brt_pasteboard_read(5, 3, NULL, 0) == unavailable);
    assert(probe.requests == 0);

    probe.failItems = YES;
    assert(brt_pasteboard_read(5, 2, NULL, 0) == unavailable);
    probe.changeOnItems = YES;
    assert(brt_pasteboard_read(5, 2, NULL, 0) == changed);
    probe.failItems = NO;
    probe.types = @[];
    assert(brt_pasteboard_read(6, 2, NULL, 0) == changed);
    probe.changeOnItems = NO;
    probe.types = nil;
    assert(brt_pasteboard_read(7, 2, NULL, 0) == unavailable);
    probe.types = @[textType];
    assert(brt_pasteboard_read(7, 2, NULL, 0) == unavailable);
    probe.huge = YES;
    assert(brt_pasteboard_read(7, 2, NULL, 0) == unavailable);
    probe.huge = NO;
    probe.changeOnData = YES;
    assert(brt_pasteboard_read(7, 2, NULL, 0) == changed);
    probe.data = [@"X" dataUsingEncoding:NSUTF8StringEncoding];
    uint8_t byte = 9;
    assert(brt_pasteboard_read(8, 2, &byte, 1) == changed && byte == 9);
    probe.changeOnData = NO;
    assert(brt_pasteboard_read(9, 2, &byte, 1) == 1 && byte == 'X');

    probe.failClear = YES;
    assert(!brt_pasteboard_publish(NULL, 0, NULL, 0, NULL, 0) && !probe.wrote);
    probe.failClear = NO;
    assert(!brt_pasteboard_publish(NULL, 0, NULL, 0, NULL, 0) && probe.wrote);
    // All three operations must translate an AppKit exception into failure.
    // An object with none of the board selectors raises on the first message.
    testBoard = (NSPasteboard *)(id)[NSObject new];
    assert(brt_pasteboard_version() == -1);
    assert(brt_pasteboard_read(0, 2, NULL, 0) == unavailable);
    assert(!brt_pasteboard_publish(NULL, 0, NULL, 0, NULL, 0));
    testBoard = nil;
}

int main(void) {
    @autoreleasepool {
        checkFailures();
        int64_t prior;
        testBoard = [NSPasteboard pasteboardWithUniqueName];
        assert(testBoard);
        @try {
            [testBoard clearContents];
            int64_t start = brt_pasteboard_version();
            assert(start >= 0);
            assert(brt_pasteboard_read(start, 2, NULL, 0) == missing);
            uint8_t f[] = {1, 0, 4, 255}, h[] = {'<', 'p', '>'}, t[] = {'A', 0, 'Z', 255, '!'};
            assert(brt_pasteboard_publish(f, sizeof f, h, sizeof h, t, sizeof t));
            int64_t version = brt_pasteboard_version();
            prior = version;
            assert(prior > 0);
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
                assert(brt_pasteboard_read(version, i, out, sizeof out) == unavailable && out[0] == 9);
                assert(brt_pasteboard_read(version, i, NULL, value.length) == unavailable);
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
        assert(brt_pasteboard_read(prior, 2, NULL, 0) == unavailable);
        assert(brt_pasteboard_read(0, 2, NULL, 0) == unavailable);
        assert(!brt_pasteboard_publish(NULL, 0, NULL, 0, NULL, 0));
    }
}
