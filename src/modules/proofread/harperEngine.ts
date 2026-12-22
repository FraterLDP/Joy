import { Dialect, LocalLinter, SuggestionKind, type LinterInit } from "harper.js";
import { NOISY_RULES, type RawLint } from "@/data/grammar";

/** Harper runs on this computer. Nothing is sent anywhere. */
export async function createHarper(
  binary: LinterInit["binary"],
): Promise<(text: string) => Promise<RawLint[]>> {
  const linter = new LocalLinter({ binary, dialect: Dialect.American });
  await linter.setup();
  const config = await linter.getLintConfig();
  await linter.setLintConfig({
    ...config,
    ...Object.fromEntries(
      NOISY_RULES.filter((rule) => rule in config).map((rule) => [rule, false]),
    ),
  });
  return async (text) => {
    // Some rules only know the straight apostrophe. The swap keeps every offset.
    const straight = text.replace(/(?<=\p{L})’(?=\p{L})/gu, "'");
    const groups = await linter.organizedLints(straight, { language: "plaintext" });
    const lints: RawLint[] = [];
    for (const [rule, items] of Object.entries(groups)) {
      for (const lint of items) {
        const span = lint.span();
        const problem = lint.get_problem_text();
        lints.push({
          rule,
          kind: lint.lint_kind(),
          start: span.start,
          end: span.end,
          message: lint.message(),
          replacements: lint.suggestions().map((item) => {
            if (item.kind() === SuggestionKind.Remove) return "";
            const value = item.get_replacement_text();
            return item.kind() === SuggestionKind.InsertAfter ? problem + value : value;
          }),
        });
        span.free();
        lint.free();
      }
    }
    return lints;
  };
}
