import defaultMdxComponents from "fumadocs-ui/mdx";
import { Step, Steps } from "fumadocs-ui/components/steps";
import type { MDXComponents } from "mdx/types";
import { SwlStamp } from "@/components/ui/swl-stamp";
import { StateChip } from "@/components/ui/state-chip";
import { TensionBar } from "@/components/ui/tension-bar";
import { DocLink } from "./doc-link";
import { IdlErrors, IdlEvents, IdlInstruction, IdlSource } from "./idl";
import { LineStateFlow } from "./line-states";
import { LossWaterfall } from "./loss-waterfall";
import { Live, Planned } from "./status";

export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaultMdxComponents,
    a: DocLink,
    Steps,
    Step,
    SwlStamp,
    StateChip,
    TensionBar,
    LossWaterfall,
    LineStateFlow,
    IdlInstruction,
    IdlErrors,
    IdlEvents,
    IdlSource,
    Planned,
    Live,
    ...components,
  };
}
