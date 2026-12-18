// Tests expect English text. Node reports the machine's language through `navigator`,
// which the plugin uses to pick its UI language, so pin it to English for every test.
Object.defineProperty(globalThis, "navigator", {
  value: { language: "en-US", languages: ["en-US"] },
  configurable: true,
  writable: true,
});
