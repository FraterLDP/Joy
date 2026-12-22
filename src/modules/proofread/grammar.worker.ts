import { slimBinary } from "harper.js/slimBinary";
import { createHarper } from "./harperEngine";

// A worker keeps typing smooth: a long paragraph can take a second to read.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<string>) => void) | null;
  postMessage: (message: unknown) => void;
};
const engine = createHarper(slimBinary);
scope.onmessage = (event) => {
  const text = event.data;
  engine
    .then((lint) => lint(text))
    .then((lints) => scope.postMessage({ text, lints }))
    .catch((error: unknown) => scope.postMessage({ text, error: String(error) }));
};
