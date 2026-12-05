import { describe, expect, it } from "vitest";
import { sqliteUrl } from "./sqliteUrl";

describe("sqliteUrl", () => {
  it("points the SQL plugin at the project index with an absolute path", () => {
    expect(sqliteUrl("/tmp/Lantern Glass")).toBe("sqlite:/tmp/Lantern Glass/.joy/index.sqlite");
    expect(sqliteUrl("C:\\Stories\\Lantern")).toBe("sqlite:C:/Stories/Lantern/.joy/index.sqlite");
  });
});
