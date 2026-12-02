# Understanding – Northside Noodle Campaign Service

## 1. Problem Understanding

The goal is to build a backend service that takes a brand's campaign brief and existing brand profile, then converts them into campaign drafts that can be validated, previewed, and launched.

The service needs to understand what the brand requested, combine that information with the brand profile where appropriate, and make sure that none of the brand's stated requirements are lost or silently replaced by defaults.

The service should also validate campaign rules, calculate budget and expected goal contributions, and ensure that launching a campaign creates exactly what was approved.

For the provided Northside Noodle example, I understand that the brief describes two campaign types:

1. **In-store influencer campaign:** Creators visit the Wicker Park shop and post a Reel about the Chili Crunch Ramen Kit.
2. **Ship-to-home UGC campaign:** Creators receive the Chili Crunch Ramen Kit and produce short videos that the brand can use in advertisements.

Both campaign drafts should preserve the creative instructions:
- Show the steam and the crunch.
- Do not show competitor brands.
- End every deliverable video with the exact CTA: "Come taste it with us on December 12th!"

## 2. Ambiguities and Potential Conflicts

I identified the following points that need clarification:

1. **Creator counts:** The brief uses the phrases "a few creators" and "some creators". These do not specify exact numbers of creators or campaign spots.

2. **Budget:** The brief mentions a budget of around $1,500. However, the brand profile shows a monthly cash budget of $2,000 and an existing December commitment of $1,300. This leaves $700 before considering the new campaign. I need to understand how the $1,500 figure should be treated.

3. **Campaign and posting dates:** December is specified as the campaign month, and the tasting event is on December 12th. However, the brief does not specify exact campaign start/end dates or posting dates.

## 3. Initial Assumptions and Decisions

- The two mechanisms described in the brief should produce two separate campaign drafts.
- The brand's explicit instructions and values take priority over profile defaults.
- Profile defaults, such as creator payments, UGC videos per creator, and turnaround days, should be used only when the brief does not specify those values.
- When creator counts are not specified, I propose using **one spot per campaign as a provisional default**. The system will clearly mark this as an assumption, explain that the brief did not specify an exact number, and allow the brand owner to confirm or change it before approval and launch.
- Any change to creator spots should trigger recalculation of the budget and expected goal contributions.
- The tasting-night CTA must appear at the end of every deliverable video, across both influencer Reels and UGC videos. The exact wording must be preserved: "Come taste it with us on December 12th!"
- All dates and month calculations should use the brand's timezone, `America/Chicago`.
- The December campaign budget calculation should account for the existing December commitment in the brand profile.
- The creative guidelines and exact CTA should be preserved in the relevant campaign drafts.

## 4. Questions

1. Should the $1,500 mentioned in the brief be treated as a hard campaign budget limit, or is it an approximate target? How should it relate to the $700 remaining December budget?

2. Is proposing one creator spot per campaign a reasonable starting point when the brief does not specify exact creator counts?

3. What campaign start/end dates and posting-date expectations should be used for the December campaigns?

4. When a campaign cannot fit within the available monthly budget, should the service wait for the brand to choose between alternatives before allowing approval and launch?

## 5. Proposed Approach

I plan to build a local TypeScript and Node.js backend with an HTTP API.

The initial implementation will use the provided fixtures and a fixture-based extractor behind an interface. This will allow the service to be tested without depending on an external LLM or API key.

The service will separate the main responsibilities:
- Extracting information from the brief.
- Creating campaign drafts using the extracted information and brand profile.
- Validating campaign rules.
- Calculating budget and expected goal contributions.
- Previewing and launching approved drafts.
- Persisting builds, drafts, and launched campaigns safely.

I will also cover failure scenarios such as slow extraction, failed builds, retries, invalid drafts, and repeated launch requests through automated tests.

The implementation will prioritize correctness, traceability, safe retries, and clear handling of ambiguity over adding unnecessary complexity.