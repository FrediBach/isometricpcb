// The app fetches nothing; a test that reaches for the network is a bug.
globalThis.fetch = () => Promise.reject(new Error('Tests run offline'));
