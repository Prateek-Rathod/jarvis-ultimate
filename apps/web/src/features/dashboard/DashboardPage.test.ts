import { describe, expect, it } from "vitest";
import { greeting } from "./greeting";

describe("greeting", () => {
  it("uses nighttime greeting across midnight", () => {
    expect(greeting(0)).toBe("Good night");
    expect(greeting(4)).toBe("Good night");
    expect(greeting(21)).toBe("Good night");
    expect(greeting(23)).toBe("Good night");
  });

  it("uses the right greeting at each daytime boundary", () => {
    expect(greeting(5)).toBe("Good morning");
    expect(greeting(11)).toBe("Good morning");
    expect(greeting(12)).toBe("Good afternoon");
    expect(greeting(16)).toBe("Good afternoon");
    expect(greeting(17)).toBe("Good evening");
    expect(greeting(20)).toBe("Good evening");
  });
});
