import { expect, it } from "vitest";
import { selectRows } from "./range-checkbox";

const ids = ["a", "b", "c", "d", "e"];

it("ticks one row, or everything between two rows in either direction", () => {
  expect([...selectRows(new Set(["e"]), ids, "b", true, null)]).toEqual(["e", "b"]);
  expect([...selectRows(new Set(["b"]), ids, "d", true, "b")]).toEqual(["b", "c", "d"]);
  expect([...selectRows(new Set(["d"]), ids, "b", true, "d")].sort()).toEqual(["b", "c", "d"]);
});

it("clears a range, and treats a row that is gone as no range", () => {
  expect([...selectRows(new Set(ids), ids, "d", false, "b")]).toEqual(["a", "e"]);
  expect([...selectRows(new Set(), ids, "d", true, "gone")]).toEqual(["d"]);
});
