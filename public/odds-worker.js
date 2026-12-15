// Hint engine: works out the chance of making each box with the held cards, off the main thread.
importScripts("scoring.js");
self.onmessage = (e) => {
  const { key, held, deck, drawLeft } = e.data;
  self.postMessage({ key, odds: self.Crib.odds(held, deck, drawLeft, 3000) });
};
