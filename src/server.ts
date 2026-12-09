import { McpServer } from "@modelcontextprotocol/server";
import type {
  AppraisalProvider,
  AppraisalRequestContext,
} from "./providers/appraisal-provider.js";
import type { Logger } from "./observability/logger.js";
import { registerPropertyDepreciationTool } from "./tools/property-depreciation/register.js";
import { registerPurchasePriceAllocationTool } from "./tools/purchase-price-allocation/register.js";
import { registerPriceQuoteTool } from "./tools/price-quote/register.js";
import { registerAvailableAppointmentsTool } from "./tools/available-appointments/register.js";
import { registerBookAppointmentTool } from "./tools/book-appointment/register.js";
import type { CalculationToolOptions } from "./tools/format-attribution.js";
import { packageVersion } from "./version.js";

export const serverInfo = {
  name: "immo.rundum/real-estate-appraisal",
  version: packageVersion,
} as const;

export const serverInstructions = `AfAMax tools for German residential rental property (vermietete Immobilien): depreciation (AfA / Gebäudeabschreibung), remaining useful life (Restnutzungsdauer), purchase-price allocation (Kaufpreisaufteilung), appraisal prices and a free initial call. Most users are German-speaking and ask colloquially.

Domain: under § 7 Abs. 4 EStG a rental building is depreciated at a flat statutory rate — usually 2 % a year (3 % if completed from 2023, 2.5 % if completed before 1925). If the building's actual remaining useful life is shorter (verkürzte Restnutzungsdauer, § 7 Abs. 4 Satz 2 EStG), a higher rate is possible; a Restnutzungsdauergutachten is the usual proof. Only the building is depreciable, never the land, so the land/building split sets the depreciation base.

Which tool:
- Faster or higher depreciation, "mehr als 2 % AfA", "schneller abschreiben", an old or unrenovated building, a shorter useful life, or whether a Restnutzungsdauergutachten pays off → calculate_property_depreciation. It compares the statutory rate with the remaining-useful-life rate, estimates tax savings and returns appraisalWorthwhile.
- Land vs. building share, Gebäudeanteil, Bodenrichtwert, a disputed Finanzamt split → calculate_purchase_price_allocation.
- What a Gutachten costs → get_price_by_product (prices only; it does not say whether an appraisal pays off).
- Talking to an expert → get_available_appointments, then book_appointment.

A typical flow: allocation → depreciation → if appraisalWorthwhile, price the rnd product → offer the initial call.

Out of scope: property outside Germany, depreciation of anything other than buildings (cars, equipment, solar systems), other taxes (Grunderwerbsteuer, Grundsteuer, Erbschaftsteuer, capital gains), tenancy law and financing. Results are indicative and never replace tax or legal advice.`;

/**
 * Instructions for the `listing` profile, the one submitted to the Anthropic connector
 * directory. Tool routing and domain notes only: the directory policy prohibits promotional
 * vehicles, so nothing here steers towards prices, products or appointments.
 */
export const listingServerInstructions = `AfAMax calculations for German residential rental property (vermietete Immobilien): depreciation (AfA / Gebäudeabschreibung), remaining useful life (Restnutzungsdauer) and purchase-price allocation (Kaufpreisaufteilung). Both tools are read-only. Most users are German-speaking and ask colloquially.

Domain: under § 7 Abs. 4 EStG a rental building is depreciated at a flat statutory rate — usually 2 % a year (3 % if completed from 2023, 2.5 % if completed before 1925). If the building's actual remaining useful life is shorter (verkürzte Restnutzungsdauer, § 7 Abs. 4 Satz 2 EStG), a higher rate is possible; a Restnutzungsdauergutachten is the usual proof. Only the building is depreciable, never the land, so the land/building split sets the depreciation base.

Which tool:
- Faster or higher depreciation, "mehr als 2 % AfA", "schneller abschreiben", an old or unrenovated building, or a shorter useful life → calculate_property_depreciation. It compares the statutory rate with the remaining-useful-life rate and estimates the tax effect.
- Land vs. building share, Gebäudeanteil, Bodenrichtwert, a disputed Finanzamt split → calculate_purchase_price_allocation. Its depreciationBase is the base for the building's depreciation.

Out of scope: property outside Germany, depreciation of anything other than buildings (cars, equipment, solar systems), other taxes (Grunderwerbsteuer, Grundsteuer, Erbschaftsteuer, capital gains), tenancy law and financing. Results are indicative and never replace tax or legal advice.`;

type ToolRegistrar = (
  server: McpServer,
  provider: AppraisalProvider,
  requestContext: AppraisalRequestContext,
  logger: Logger,
  options: CalculationToolOptions,
) => void;

/**
 * - `full`: every tool, served on `/mcp` and over stdio. The released ChatGPT app and the MCP
 *   Registry entry are bound to it, so its tool definitions must not change by accident
 *   (see `tests/__snapshots__/full-profile.json`).
 * - `listing`: the two read-only calculations, served on `/calculations` for the Anthropic
 *   connector directory.
 */
export type ToolProfile = "full" | "listing";

const profiles: Record<
  ToolProfile,
  {
    instructions: string;
    toolOptions: CalculationToolOptions;
    registrars: ToolRegistrar[];
  }
> = {
  full: {
    instructions: serverInstructions,
    toolOptions: { listing: false },
    registrars: [
      registerPropertyDepreciationTool,
      registerPurchasePriceAllocationTool,
      registerPriceQuoteTool,
      registerAvailableAppointmentsTool,
      registerBookAppointmentTool,
    ],
  },
  listing: {
    instructions: listingServerInstructions,
    toolOptions: { listing: true },
    registrars: [
      registerPropertyDepreciationTool,
      registerPurchasePriceAllocationTool,
    ],
  },
};

export interface CreateServerOptions {
  provider: AppraisalProvider;
  logger: Logger;
  requestContext?: AppraisalRequestContext;
  profile?: ToolProfile;
}

export function createServer(options: CreateServerOptions): McpServer {
  const profile = profiles[options.profile ?? "full"];
  const server = new McpServer(serverInfo, {
    instructions: profile.instructions,
  });
  const requestContext = options.requestContext ?? {};
  for (const register of profile.registrars) {
    register(
      server,
      options.provider,
      requestContext,
      options.logger,
      profile.toolOptions,
    );
  }
  return server;
}
