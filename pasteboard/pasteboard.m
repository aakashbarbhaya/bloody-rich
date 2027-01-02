#import <AppKit/AppKit.h>

// The standalone host test supplies its own private board.
#ifndef BRT_BOARD
#define BRT_BOARD NSPasteboard.generalPasteboard
#endif

static NSString *const fragmentType = @"org.bloodyrichtext.fragment";
static NSString *const htmlType = @"public.html";
static NSString *const textType = @"public.utf8-plain-text";

bool brt_pasteboard_publish(const uint8_t *fragment, size_t nf,
                            const uint8_t *html, size_t nh,
                            const uint8_t *text, size_t nt) {
    @autoreleasepool {
        @try {
            NSPasteboardItem *item = [NSPasteboardItem new];
            if (![item setData:[NSData dataWithBytes:fragment length:nf] forType:fragmentType] ||
                ![item setData:[NSData dataWithBytes:html length:nh] forType:htmlType] ||
                ![item setData:[NSData dataWithBytes:text length:nt] forType:textType]) return false;
            NSArray *items = @[item];
            NSPasteboard *board = BRT_BOARD;
            if (!board || [board clearContents] < 0) return false;
            return [board writeObjects:items];
        } @catch (NSException *exception) {
            return false;
        }
    }
}

int64_t brt_pasteboard_version(void) {
    @autoreleasepool {
        @try {
            NSPasteboard *board = BRT_BOARD;
            return board ? board.changeCount : -1;
        } @catch (NSException *exception) {
            return -1;
        }
    }
}

// Read only the first item, never splice together representations from
// different items. A zero capacity asks for length. Never truncate on a race.
enum { missing = -1, changed = -2, unavailable = -3 };

int64_t brt_pasteboard_read(int64_t version, uint32_t kind, uint8_t *out, size_t capacity) {
    @autoreleasepool {
        @try {
            NSString *type;
            switch (kind) {
                case 0: type = fragmentType; break;
                case 1: type = htmlType; break;
                case 2: type = textType; break;
                default: return unavailable;
            }
            NSPasteboard *board = BRT_BOARD;
            if (!board || version < 0) return unavailable;
            if (board.changeCount != version) return changed;
            NSArray<NSPasteboardItem *> *items = board.pasteboardItems;
            NSPasteboardItem *item = items.firstObject;
            NSArray *types = item.types;
            bool offered = [types containsObject:type];
            NSData *data = offered ? [item dataForType:type] : nil;
            if (board.changeCount != version) return changed;
            if (!items || (item && !types)) return unavailable;
            if (!offered) return missing;
            if (!data || data.length > INT64_MAX) return unavailable;
            if (capacity) {
                if (capacity != data.length || !out) return unavailable;
                [data getBytes:out length:capacity];
            }
            return (int64_t)data.length;
        } @catch (NSException *exception) {
            return unavailable;
        }
    }
}
