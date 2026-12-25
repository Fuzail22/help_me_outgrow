# What the browser tests cover (customer side)

Every option a customer can use, and the browser test that goes through it end to end on the local stack (real
platform, real browser, test checkout). Add a row when you add an option; a row without a test is a gap.

## Choosing a topic and times (onboarding)

| Option | Test |
| --- | --- |
| Landing → topic → times → duration → consent → sign in → allow → first note | first-cut: Android Chrome … under 60 seconds |
| Topic search (words, topic tags, note tags), tag chips, order, My recent, recent searches | search; audiences: topic search on the picker |
| Suggested for you (notice OK / Turn off) | suggestions |
| Days of the week, own times, add and remove a time, Back keeps choices, another time zone | customer-options: onboarding choices |
| Not enough notes: earlier end, fewer times, loop | v2-flows: onboarding warns … three ways to fit |
| Already following that topic | customer-options: onboarding choices |
| Notes too close to another topic's | customer-options: onboarding choices |
| Notification permission blocked | first-cut: a blocked permission prompt |
| iPhone: Add to Home Screen guide, iOS too old, "I would use this on my iPhone", Home Screen app flow | iphone |
| Times allowed follow paid and earned extras (not the base 3) | purchases-in-use: one more a day …; paid-products: bundle |
| Times chosen for a topic with more allowed are trimmed for one with fewer (Back, or a remembered draft) | purchases-in-use: times … not carried |
| The limit drops mid-way: the last step goes back to the times with why | purchases-in-use: if the limit drops mid-way |
| Topics shown only to some groups or people; only their groups' topics | audiences; groups-only |

## Notes and the quote page

| Option | Test |
| --- | --- |
| A note arrives at local time (DST, two time zones) | first-cut: a 07:00 slot fires … |
| Tap, Helpful + comment | first-cut: tapping the notification … |
| Not for me + comment | customer-options: "Not for me" with a comment |
| Rating from the notification's buttons; refused rating; one-tap page | first-cut: R1 tests |
| Image only on the quote page; a note's own link | iphone: image content; import |
| Install card after the third note (Install) | customer-options: small options |
| Last days: "Choose what's next" → loop, extend, new course | v2-flows: the last days of a course |

## My notes

| Option | Test |
| --- | --- |
| Pause, resume, change times, stop with a reason | first-cut: manage page |
| Stopped courses under Earlier (no changes) | customer-options: "Not for me" … Earlier |
| "You can have up to N a day now" → Add a time | purchases-in-use: a course already running |
| A paid privilege ends in under 3 days (reminder) | paid-products: ending soon, then ended |
| You might also like → that topic's times | customer-options: small options |
| Install card: Not now | customer-options: small options |
| This device on/off, silent reconnect, stop on this device | first-cut: lost subscription; iphone |
| Suggestions switch | suggestions |
| Sign out | customer-options: … signing out |
| Erase my data | first-cut: erase my data |

## Levels and rewards (VAVP)

| Option | Test |
| --- | --- |
| Level by a link visit (own device does not count); celebration once; reward: more times a day | growth: a friend opens my link …; vavp-levels: "all of these" |
| Level by rating 9 notes; reward: longer course (also on the running course) | vavp-levels: level 1 by rating 9 notes |
| Level by a friend joining; level 2; picks on the page; rewards stack by the larger | vavp-levels: a friend joins … |
| Social post: sent, rejected (does not count), approved (counts) | growth: a social post …; vavp-levels: "all of these" |
| "All of these" levels | vavp-levels: "all of these" |
| Reward: your own topic → write it → choose it | vavp-levels: "all of these" |
| Share my link (copied without a share sheet) | customer-options: small options |

## Paid (Upgrade)

| Option | Test |
| --- | --- |
| One more a day (₹10, then ₹50): bought, then 4 times in onboarding; other topics stay at 3 | upgrade; purchases-in-use |
| Three more a day (₹109): 6 times; the 3-per-topic cap says so | paid-products: bundle |
| 3 more notes (₹10), 20 more notes (₹50): applied to the running course | paid-products: more notes |
| Own topic, just for you: bought, created, offered | purchases-in-use: own topic |
| Own topic, open to others: review → approved (everyone) / rejected (nobody) | paid-products: own topic open to others |
| Payment failed, then paid | purchases-in-use: a failed payment |
| Payment cancelled; waiting for confirmation, then paid | paid-products: payment outcomes |
| Abroad: US dollars; sales abroad off: waitlist; India unaffected | paid-products: pricing … waitlist |
| Pricing page follows the owner's prices | paid-products: pricing |
| What you have; ends in under 3 days; after the end: extra time and own topic stop, courses go on | paid-products: ending soon, then ended |
| Admin: orders, the buyer's privileges | upgrade |

Razorpay's and Stripe's own checkout pages load from the providers and are not run here; their signatures, webhooks
and refusals are covered by the api tests (`api/tests/g5-payments.test.ts`), and what each purchase unlocks by
`api/tests/g5-using-purchases.test.ts`.

## Own topic, journal, legal

| Option | Test |
| --- | --- |
| Own topic: add notes, spam-wording flag, edit a note, 150-note cap, follow it | growth: an owner grants an own topic; customer-options: own topic notes |
| Journal: write from a note, own-time reminders (Write now, Later), export | journal |
| Journal: mood, delete one, older entries, "Journal on this", no reminders, delete everything | customer-options: journal |
| Privacy, Terms, Pricing, Refunds, Contact | customer-options: small options |

## Admin: campaign links

| Option | Test |
| --- | --- |
| Make a link (suggested source, channel's medium; custom medium), used source refused, copy, open on a phone (one visit per session), sign up, course, purchase → the row's numbers; unknown source → register; edit where it went; archive; filter, sort | campaign-links |
