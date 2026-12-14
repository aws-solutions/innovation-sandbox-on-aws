// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach } from "vitest";

/**
 * Gives each test in the calling suite a working, empty `sessionStorage`.
 * `setupTests.tsx` replaces it with a stub that stores nothing, which suits
 * Amplify's mocked storage but not per-tab state such as the acting role.
 */
export function installMemorySessionStorage(): void {
  let original: Storage;

  beforeEach(() => {
    original = globalThis.sessionStorage;
    const items = new Map<string, string>();
    const memoryStorage: Storage = {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => {
        items.set(key, String(value));
      },
      removeItem: (key) => {
        items.delete(key);
      },
      clear: () => {
        items.clear();
      },
      key: (index) => [...items.keys()][index] ?? null,
      get length() {
        return items.size;
      },
    };
    globalThis.window.sessionStorage = memoryStorage;
  });

  afterEach(() => {
    globalThis.window.sessionStorage = original;
  });
}
