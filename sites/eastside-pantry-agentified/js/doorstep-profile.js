// The pantry's Doorstep Service Eligibility Profile (version 0.1), built from the same
// data the page shows, so the published rules cannot drift from the page's own words.
// scripts/sync-doorstep-profile.mjs writes it into agent-manifest.json under "x-doorstep".
import { PantryData } from "./pantry-data.js";

/**
 * :return: The profile to publish.
 */
export function doorstepProfile() {
  return {
    profile_version: "0.1",
    provider: {
      name: PantryData.NAME,
      demo: true,
      notice: PantryData.DEMO_NOTICE,
    },
    services: PantryData.SERVICES.map((service) => ({
      id: service.id,
      name: service.name,
      category: service.category,
      who: service.who,
      requires: [...service.requires],
      eligibility: service.eligibility,
      unmet: service.unmet,
      documents: [...service.documents],
      bring: service.bring,
      booking: service.booking,
    })),
  };
}
