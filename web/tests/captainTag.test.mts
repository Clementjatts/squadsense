// Checks the captain's tag on the pitch (lib/format.ts): it shows what he's
// worth with the armband, his xP doubled (tripled with Triple Captain), so
// the tags on the pitch add up to the week's total.
// Run with: npm test

import { armbandXp } from "../lib/format.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

const normal = armbandXp(6.2, 2);
const triple = armbandXp(6.2, 3);

check("a normal captain shows his xP doubled", normal.text === "12.4");
check("a Triple Captain shows his xP tripled", triple.text === "18.6");
check("the multiplier is shown beside it", normal.multiplier === "×2" && triple.multiplier === "×3");
check("screen readers hear the sum", triple.label === "18.6 expected points as captain (6.2 × 3)");
check("rounding happens after multiplying", armbandXp(4.25, 3).text === "12.8");
