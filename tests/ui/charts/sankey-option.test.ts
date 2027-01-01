import { expect, test } from "vitest";
import { flowOrder } from "../../../src/domain/sankey";
import { buildSankeyOption, flowSteps, MODELLED_OPACITY } from "../../../src/ui/charts/sankey-option";
import { flowInteraction, flowLinks, flowNodes, nodeAlign } from "./option-reader";
import { invention, PALETTE } from "./sankey-fixtures";

const fmt = (c: number) => `$${c / 100}`;
const build = (flow = invention(), view: "bank" | "paycheck" = "bank") => buildSankeyOption(flow, "ink-and-signal", false, PALETTE, view, fmt);

test("every band the flow has is drawn, with its amount unchanged", () => {
  const flow = invention();
  flow.links[1].modelled = true;
  const option = build(flow);
  const drawn = flowLinks(option);
  expect(drawn.map((l) => [l.source, l.target, l.cents])).toEqual(flow.links.map((l) => [l.from, l.to, l.cents]));
  expect(flowNodes(option)).toEqual(flowOrder(flow));
  // A modelled band is fainter; the others are not.
  expect(drawn.map((l) => l.opacity === MODELLED_OPACITY)).toEqual([false, true, false, false, false]);
});

test("the paycheck view aligns left and the bank view justifies", () => {
  expect(nodeAlign(build(invention(), "paycheck"))).toBe("left");
  expect(nodeAlign(build(invention(), "bank"))).toBe("justify");
});

test("in a narrow box a long name is cut so its amount still shows", () => {
  const flow = invention();
  const long = flow.nodes[flow.nodes.length - 1];
  long.label = "A spending line with a very long name";
  const written = (narrow: boolean) => (buildSankeyOption(flow, "ink-and-signal", false, PALETTE, "bank", fmt, narrow) as
    { series: { label: { formatter: (p: { name: string }) => string } }[] }).series[0].label.formatter({ name: long.id });
  expect(written(false)).toContain(long.label);
  expect(written(true)).toContain("{n|A spending line with a ve…}");
  expect(written(true).split("{a|")[1]).toBe(written(false).split("{a|")[1]);
});

test("in a narrow box the paycheck view keeps every end in the last column, where there is room for its name", () => {
  expect(nodeAlign(buildSankeyOption(invention(), "ink-and-signal", false, PALETTE, "paycheck", fmt, true))).toBe("justify");
});

test("no band can be dragged, and only the bands that open rows show a pointer", () => {
  const { draggable, pointerNodes } = flowInteraction(build());
  expect(draggable).toBe(false);
  expect(pointerNodes.sort()).toEqual(["cat:Groceries", "cat:Rent", "in:Paychecks", "saving"]);
});

test("a narrow chart names only where the money ends up, and lists the places it passes through", () => {
  const flow = invention();
  const unnamed = (narrow: boolean) => {
    const option = buildSankeyOption(flow, "ink-and-signal", false, PALETTE, "bank", fmt, narrow) as
      { series: { data: { name: string; label?: { show: boolean } }[] }[] };
    return option.series[0].data.filter((n) => n.label?.show === false).map((n) => n.name);
  };
  const senders = [...new Set(flow.links.map((l) => l.from))].sort();
  expect(unnamed(false)).toEqual([]);
  expect(unnamed(true).sort()).toEqual(senders);
  const steps = flowSteps(flow);
  expect(steps.map((s) => s.id).sort()).toEqual(senders);
  for (const s of steps) expect(s.cents).toBe(flow.links.filter((l) => l.from === s.id).reduce((n, l) => n + l.cents, 0));
});
