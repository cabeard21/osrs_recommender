import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RunBar } from "./RunBar";

afterEach(() => vi.unstubAllGlobals());

it("tracks height only for the active bar and resets the offset on unmount", () => {
  const tracked = new Set<Element>();
  let onResize: () => void = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      element?: Element;
      constructor(callback: () => void) {
        onResize = callback;
      }
      observe(element: Element) {
        this.element = element;
        tracked.add(element);
      }
      disconnect() {
        if (this.element) tracked.delete(this.element);
      }
    },
  );
  const bars = (pvp: boolean) => (
    <>
      <RunBar active={!pvp} actions={<button>Run</button>}>
        <h1>Regular</h1>
      </RunBar>
      <RunBar active={pvp} actions={<button>Run PvP</button>}>
        <h1>PvP</h1>
      </RunBar>
    </>
  );
  const { rerender, unmount } = render(bars(false));
  const bar = (text: string) => screen.getByText(text).closest("section");
  const height = () =>
    document.documentElement.style.getPropertyValue("--protocol-height");
  expect([...tracked]).toEqual([bar("Regular")]);
  Object.defineProperty(bar("PvP"), "offsetHeight", { value: 108 });
  rerender(bars(true));
  expect([...tracked]).toEqual([bar("PvP")]);
  onResize();
  expect(height()).toBe("108px");
  unmount();
  expect(tracked.size).toBe(0);
  expect(height()).toBe("");
});
