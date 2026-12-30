import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { UpdateSnapshot } from "../../ipc/bindings/UpdateSnapshot";
import { settingsInner } from "../window/settingsLayout";
import { textMetrics, wrapLines, type Face, type TextMetrics } from "../window/textMetrics";
import { pageFor, type UpdatePage } from "./updatePage";
import { KEYS, PROBLEMS } from "./updateTexts";
import { UpdateView } from "./UpdateView";

const at = (change: Partial<UpdateSnapshot>): UpdateSnapshot => ({
  phase: "offered",
  installed: "1.1.0",
  offered: "1.2.0",
  received: null,
  total: null,
  problem: null,
  news: false,
  ...change,
});
const OFFER = pageFor("notice", at({}));
const HALF = pageFor("notice", at({ phase: "downloading", received: 5e6, total: 10e6 }));
const INSTALLING = pageFor("notice", at({ phase: "installing" }));
const NEWS_PAGE = pageFor("news", at({}));

function setup(page: UpdatePage) {
  const onKey = vi.fn();
  const onClose = vi.fn();
  const element = (next: UpdatePage) => <UpdateView page={next} onKey={onKey} onClose={onClose} />;
  const view = render(element(page));
  return { ...view, onKey, onClose, show: (next: UpdatePage) => view.rerender(element(next)) };
}
const keys = () => screen.queryAllByRole("button").map((key) => key.textContent);

describe("UpdateView", () => {
  it("is a region named by its heading, which takes focus, with the version beside it", () => {
    setup(OFFER);

    expect(screen.getByRole("region", { name: "New version ready" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "New version ready" })).toHaveFocus();
    expect(screen.getByText("1.2.0")).toBeInTheDocument();
  });

  it("has the keys in order, the yes light, and tells which was pressed", async () => {
    const user = userEvent.setup();
    const { onKey, onClose } = setup(OFFER);

    expect(keys()).toEqual(["Update now", "Not now", "Skip this version", "Close"]);
    expect(screen.getByRole("button", { name: "Update now" })).toHaveClass("update__lit");
    expect(document.querySelectorAll(".update__lit")).toHaveLength(1);
    for (const name of ["Update now", "Not now", "Skip this version"]) {
      await user.click(screen.getByRole("button", { name }));
    }
    await user.click(screen.getByRole("button", { name: "Close updates" }));

    expect(onKey.mock.calls).toEqual([["updateNow"], ["notNow"], ["skip"]]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("says a failure on the dark band, in the status that was already there", () => {
    const { show } = setup(OFFER);
    const status = screen.getByRole("status");
    expect(status).not.toHaveClass("update__alert");

    show(pageFor("notice", at({ problem: "badSignature" })));

    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent(PROBLEMS.badSignature);
    expect(status).toHaveClass("update__alert");
  });

  it("fills the bar in whole art pixels and says how much there is", () => {
    setup(HALF);

    const bar = screen.getByRole("progressbar", { name: "Getting it ready" });
    expect(bar).toHaveAttribute("aria-valuenow", "50");
    expect((bar.firstElementChild as HTMLElement).style.getPropertyValue("--w")).toBe("84");
    expect(screen.getByText("5 of 10 MB")).toBeInTheDocument();
  });

  it("leaves the bar empty and without a value while the size is not known", () => {
    setup(pageFor("notice", at({ phase: "downloading" })));

    const bar = screen.getByRole("progressbar");
    expect(bar).not.toHaveAttribute("aria-valuenow");
    expect((bar.firstElementChild as HTMLElement).style.getPropertyValue("--w")).toBe("0");
  });

  it("puts focus on the heading when the key that had it leaves", async () => {
    const user = userEvent.setup();
    const { show } = setup(OFFER);
    await user.click(screen.getByRole("button", { name: "Update now" }));

    show(HALF);
    expect(screen.getByRole("heading", { name: "Getting it ready" })).toHaveFocus();

    screen.getByRole("button", { name: "Close updates" }).focus();
    show(INSTALLING);
    expect(keys()).toEqual([]);
    expect(screen.getByRole("heading", { name: "Updating" })).toHaveFocus();
  });

  it("leaves focus where it is while the page only moves on", () => {
    const { show } = setup(HALF);
    const close = screen.getByRole("button", { name: "Close updates" });
    close.focus();

    show(pageFor("notice", at({ phase: "downloading", received: 6e6, total: 10e6 })));

    expect(close).toHaveFocus();
  });

  it("lists the news", () => {
    setup(NEWS_PAGE);

    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(keys()).toEqual(["Full notes on GitHub", "Close"]);
  });
});

describe("every page fits the panel", () => {
  const PAGES: [string, UpdatePage][] = [
    ["offer", OFFER],
    ...Object.keys(PROBLEMS).map((problem): [string, UpdatePage] => [
      problem,
      pageFor("notice", at({ problem: problem as keyof typeof PROBLEMS })),
    ]),
    ["downloading", HALF],
    ["installing", INSTALLING],
    ["news", NEWS_PAGE],
    ["news, notes not opened", pageFor("news", at({}), true)],
    ["up to date", pageFor("updates", at({ phase: "upToDate", offered: null }))],
    ["looking", pageFor("updates", at({ phase: "looking", offered: null }))],
    ["look failed", pageFor("updates", at({ phase: "idle", offered: null, problem: "unreachable" }))],
    ["off", pageFor("updates", at({ phase: "off", offered: null }))],
  ];

  /** The art pixels of a page: the measures of update.css over the text metrics. */
  function height(page: UpdatePage, m: TextMetrics): number {
    const { w } = settingsInner();
    const blocks = [m.line];
    if (page.body) blocks.push(m.line * wrapLines(page.body, page.alert ? w - 6 : w, m) + (page.alert ? 4 : 0));
    for (const item of page.items ?? []) blocks.push(m.line * wrapLines(item, w - 8, m));
    if (page.progress !== undefined) blocks.push(8);
    if (page.note) blocks.push(m.line * wrapLines(page.note, w, m));
    if (page.keys.length) blocks.push(page.keys.length * m.key + (page.keys.length - 1) * 4);
    if (page.close) blocks.push(m.key + 1);
    return blocks.reduce((total, block) => total + block, (blocks.length - 1) * 6);
  }

  it.each(PAGES)("%s, at 2x, 3x and 4x in both faces", (_name, page) => {
    for (const scale of [2, 3, 4]) {
      for (const face of ["pixel", "accessible"] as Face[]) {
        const m = textMetrics(scale, face);
        const where = `${scale}x ${face}`;
        expect(height(page, m), where).toBeLessThanOrEqual(settingsInner().h);
        // A longer version, as 1.20.30, stays on the row of the heading.
        expect(m.width(`${page.heading} 1.20.30`), where).toBeLessThanOrEqual(settingsInner().w);
        for (const key of page.keys) expect(m.width(KEYS[key]) + 6, where).toBeLessThanOrEqual(settingsInner().w);
      }
    }
  });
});
