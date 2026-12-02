<!--
  Product Vision — maintained by the Autopilot Architect.
  Lives in the PROJECT ROOT and is loaded into every agent's context (like CLAUDE.md),
  so keep it CONCISE: a shared north star every play must conform to, not a spec.
-->

# Product Vision

## Problem
Coimbra Metrobus riders can't easily see where the buses are right now or how soon one
will reach their stop, so deciding when to leave home or work is guesswork.

## Vision
A mobile-first web app that opens straight onto a map showing where you are, your nearest
Metrobus stop (or any stop you tap), the live position of every Metrobus bus, and how many
minutes each approaching bus is from that stop. You look at it and decide when to leave.

## Target users
- **Primary: the owner.** A regular Metrobus rider checking a phone before heading out.
  They need to see at a glance how far away the next buses are. They can switch on a built-in
  profile tailored to their own commute.
- **Secondary: any Metrobus rider** with the same need. They use it anonymously, with
  nothing to set up.

## Core value & principles
- **Glanceable.** Open it, see the map, get the answer in seconds. The map is the product.
- **Real time, honestly labelled.** Bus positions and "minutes away" update continuously. Until
  a live feed exists, they are estimated from the timetable and clearly marked as scheduled: a
  visible label covers them, and a scheduled bus always looks different from a live one, though
  it need not carry its own label. Live data replaces the estimates when it becomes available.
  Estimated or stale data is never shown as live.
- **Location-aware.** Use the device's location to find the nearest stop automatically. The
  user can tap any other stop to look at it instead; tapping away goes back to the nearest one.
  The owner profile is the only exception to "nearest".
- **Mobile first.** Designed for a phone screen and one-handed use. Desktop is secondary.
- **Simple over featureful.** Show information and let the user decide. No planning logic, apart
  from the owner profile's fixed rules.
- **One built-in owner profile.** A settings view holds a "Hugo profile" switch, off by default
  and remembered on the device. Off, the app behaves the same for everyone. On, it applies fixed
  rules for the owner's Fernando Namora ↔ Portagem commute: which approaching buses it highlights,
  and which stop it shows near Loja do Cidadão or Aeminium (the one with the soonest bus to
  Fernando Namora, not the nearest). It only chooses what to show from the same timetable facts;
  the user still decides when to leave.

## Non-goals
- No other transport: Metrobus only (no SMTUC, trains or other operators).
- No user accounts, sign-in, user-created profiles or saved favourites. The built-in owner
  profile is the only personalisation.
- No general trip or route planning beyond the owner profile's fixed rules, no walking-time
  calculation, no "leave now" recommendations.
- No push notifications or alerts.
