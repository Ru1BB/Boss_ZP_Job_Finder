// The legacy PDF.js build still calls Promise.withResolvers. Keep this shim
// inside the reader bundle so it doesn't change the site's Promise constructor.
const NativePromise = globalThis.Promise;
export const Promise = NativePromise.withResolvers ? NativePromise : class extends NativePromise {
  static withResolvers() {
    let resolve, reject;
    const promise = new this((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  }
};
