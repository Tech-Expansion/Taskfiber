# Phone checklist (real devices)

What the automated checks cannot cover: a real iPhone (Safari) and a real Android phone. The automated runs use
Playwright's WebKit with the iPhone 13 profile and Chrome with the Pixel 7 profile (docs/TEST_REPORT.md), which match
the engines and screen sizes but not the hardware, the on-screen keyboard or iOS's tab suspension.

About 10 minutes per phone, on https://taskfiber.texlabs.org. Testnet only; nothing costs real money.

## iPhone (Safari, iOS 16.4 or later)

1. **Landing.**
   - The red light lines move behind the page. On a slow phone they may stop after a few seconds: by design, the
     scene settles on a still frame when the phone cannot keep up, so the node and the page stay fast.
   - The glowing knot turns, below the buttons.
   - No "Built with Spline" badge.
   - Scrolling is smooth.
   - Nothing sits under the notch or the home bar.
2. **Rotate the phone.** The lines and the knot fill the new shape, and nothing is stretched or cut off.
3. **Tap "Start working".**
   - Type a name: the page must not zoom in when the field is focused.
   - Tap "Continue".
4. **Node password** (12+ characters, twice), then "Create & start node".
   - Most important on an iPhone: until a WebKit bug was worked around (2026-12-02), the payout channel (step 6)
     sometimes never became ready in Safari's engine. Note how long it takes (about 2 minutes expected); try steps 3
     to 6 twice.
   - The header's dot turns green, and the panel says "Node online", within about 20 s.
5. **Open "Cat, dog or other?" and start the qualification.**
   - Answer by tapping.
   - The picture and the answers fit on one screen.
   - The submit bar stays at the bottom, above the home bar.
6. **Keep the tab open** until the payout channel is ready (about 2 minutes). Then label a batch and submit.
   - "Paid … after submit" shows within a few seconds.
   - Earnings show a plain 0 or a number, never "⊘".
7. **Switch to another app for a minute, then come back.**
   - The node reconnects, or asks for the password again.
   - Payouts that were waiting arrive.
8. **Requester:**
   - "Exit", then "Request".
   - Open the demo link: https://taskfiber.texlabs.org/api/demo/login.
   - The dashboard fits the screen; the results table scrolls sideways inside its panel.
   - CSV / JSON open.

## Android (Chrome)

Steps 1 to 8 as above.

## Desktop Safari and Firefox

Steps 1, 3 to 6, and 8 on a Mac (Safari 16.4+) and in Firefox (145+). In an older Firefox or Safari the worker page
must say "Update your browser to run a Fiber node", not hang.

## If something is wrong

Note:
- the phone model and iOS/Android version;
- the step;
- a screenshot.

Then send it to the developer.
