// The plugin uses window.setTimeout & co. (popout-safe); in Node tests, window is the global object.
(globalThis as unknown as { window: typeof globalThis }).window = globalThis;
