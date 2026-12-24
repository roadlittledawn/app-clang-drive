// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { TokenInput } from "./token-input";

afterEach(cleanup);

function Harness({ initial = [] as string[] }) {
  const [values, setValues] = useState(initial);
  return (
    <>
      <TokenInput id="t" label="Tags" values={values} onChange={setValues} />
      <output>{values.join("|")}</output>
    </>
  );
}

describe("TokenInput", () => {
  it("adds with Enter or a comma, skipping duplicates", async () => {
    render(<Harness initial={["wedding"]} />);
    await userEvent.type(screen.getByLabelText("Tags"), "family{Enter}Wedding{Enter}beach, 1985,");
    expect(screen.getByRole("status").textContent).toBe("wedding|family|beach|1985");
  });

  it("removes with the token's button or Backspace in an empty field", async () => {
    render(<Harness initial={["a", "b", "c"]} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove b" }));
    expect(screen.getByRole("status").textContent).toBe("a|c");
    await userEvent.type(screen.getByLabelText("Tags"), "{Backspace}");
    expect(screen.getByRole("status").textContent).toBe("a");
  });
});
