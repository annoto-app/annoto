import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { Drop, MRow } from "./Drop";

describe("Drop", () => {
  it("hides panel initially", () => {
    render(
      <Drop label="Type">
        {() => <MRow onClick={() => {}}>Page</MRow>}
      </Drop>
    );
    expect(screen.queryByRole("button", { name: "Page" })).toBeNull();
  });

  it("shows panel when trigger is clicked", () => {
    render(
      <Drop label="Type">
        {() => <MRow onClick={() => {}}>Page</MRow>}
      </Drop>
    );
    fireEvent.click(screen.getByRole("button", { name: /type/i }));
    expect(screen.getByRole("button", { name: "Page" })).toBeInTheDocument();
  });

  it("calls MRow onClick when row is clicked", () => {
    const fn = vi.fn();
    render(
      <Drop label="Type">
        {() => <MRow onClick={fn}>Page</MRow>}
      </Drop>
    );
    fireEvent.click(screen.getByRole("button", { name: /type/i }));
    fireEvent.click(screen.getByRole("button", { name: "Page" }));
    expect(fn).toHaveBeenCalledOnce();
  });

  it("closes panel when scrim is clicked", () => {
    render(
      <Drop label="Type">
        {() => <MRow onClick={() => {}}>Page</MRow>}
      </Drop>
    );
    fireEvent.click(screen.getByRole("button", { name: /type/i }));
    expect(screen.getByRole("button", { name: "Page" })).toBeInTheDocument();
    // scrim has no role, find via test-id
    fireEvent.click(document.querySelector(".qb-scrim")!);
    expect(screen.queryByRole("button", { name: "Page" })).toBeNull();
  });

  it("closes panel on Escape key", () => {
    render(
      <Drop label="Type">
        {() => <MRow onClick={() => {}}>Page</MRow>}
      </Drop>
    );
    fireEvent.click(screen.getByRole("button", { name: /type/i }));
    expect(screen.getByRole("button", { name: "Page" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Page" })).toBeNull();
  });

  it("renders with custom kind class", () => {
    render(
      <Drop label="Status" kind="prop">
        {() => <MRow onClick={() => {}}>Done</MRow>}
      </Drop>
    );
    const trigger = screen.getByRole("button", { name: /status/i });
    expect(trigger.className).toContain("qb-chip--prop");
  });
});

describe("MRow", () => {
  it("renders children", () => {
    render(<MRow onClick={() => {}}>Page</MRow>);
    expect(screen.getByText("Page")).toBeInTheDocument();
  });

  it("shows check icon when on=true", () => {
    const { container } = render(<MRow onClick={() => {}} on>Active</MRow>);
    // lucide Check renders an svg
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
  });

  it("does not show check icon when on=false", () => {
    const { container } = render(<MRow onClick={() => {}} on={false}>Inactive</MRow>);
    const svg = container.querySelector("svg");
    expect(svg).toBeNull();
  });

  it("applies on class when on=true", () => {
    const { container } = render(<MRow onClick={() => {}} on>Active</MRow>);
    expect(container.firstChild).toHaveClass("on");
  });
});
