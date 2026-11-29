import type { Metadata } from "next";
import { SiteHeader } from "@/components/landing/site-header";
import { Hero } from "@/components/landing/hero";
import { Gap } from "@/components/landing/gap";
import { HowItWorks } from "@/components/landing/how-it-works";
import { Waterfall } from "@/components/landing/waterfall";
import { TightenOnly } from "@/components/landing/tighten-only";
import { AfterDrift } from "@/components/landing/after-drift";
import { LookthroughTeaser } from "@/components/landing/lookthrough-teaser";
import { Closing, SiteFooter } from "@/components/landing/closing";
import { SmoothScroll } from "@/components/landing/smooth-scroll";
import "@/components/landing/landing.css";

export const metadata: Metadata = {
  title: "About",
  description:
    "Bollard lends USDC to vetted trading firms on Solana. Every line is part-secured, checked by the program at every draw, and public on Lookthrough.",
};

export default function About() {
  return (
    <>
      <SmoothScroll />
      <SiteHeader />
      <main>
        <Hero />
        <Gap />
        <HowItWorks />
        <Waterfall />
        <TightenOnly />
        <AfterDrift />
        <LookthroughTeaser />
        <Closing />
      </main>
      <SiteFooter />
    </>
  );
}
