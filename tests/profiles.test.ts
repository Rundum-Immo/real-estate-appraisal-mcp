import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../src/observability/logger.js";
import { createServer } from "../src/server.js";
import {
  validAvailabilityOutput,
  validInput,
  validOutput,
  validPriceQuoteOutput,
  validPurchasePriceAllocationInput,
  validPurchasePriceAllocationOutput,
  validVerificationRequiredOutput,
} from "./fixtures.js";

function createProvider() {
  return {
    calculatePropertyDepreciation: vi.fn(async () => validOutput),
    calculatePurchasePriceAllocation: vi.fn(
      async () => validPurchasePriceAllocationOutput,
    ),
    getPriceQuote: vi.fn(async () => validPriceQuoteOutput),
    getAvailableAppointments: vi.fn(async () => validAvailabilityOutput),
    bookAppointment: vi.fn(async () => validVerificationRequiredOutput),
  };
}

async function connect(server: ReturnType<typeof createServer>) {
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

describe("full profile (/mcp)", () => {
  // The released ChatGPT app and the MCP Registry entry are bound to /mcp, and OpenAI
  // re-reviews any change to an approved tool definition. This snapshot must only change
  // on purpose.
  it("keeps the published tool definitions, instructions and result texts unchanged", async () => {
    const { client, close } = await connect(
      createServer({ provider: createProvider(), logger: createLogger("error") }),
    );
    const { tools } = await client.listTools();
    const depreciation = await client.callTool({
      name: "calculate_property_depreciation",
      arguments: validInput,
    });
    const allocation = await client.callTool({
      name: "calculate_purchase_price_allocation",
      arguments: validPurchasePriceAllocationInput,
    });
    await expect(
      JSON.stringify(
        {
          instructions: client.getInstructions(),
          tools,
          results: [depreciation.content, allocation.content],
        },
        null,
        2,
      ),
    ).toMatchFileSnapshot("./__snapshots__/full-profile.json");
    await close();
  });
});

describe("listing profile (/calculations)", () => {
  async function connectListing() {
    const provider = createProvider();
    return {
      provider,
      ...(await connect(
        createServer({
          provider,
          logger: createLogger("error"),
          profile: "listing",
        }),
      )),
    };
  }

  it("advertises only the two read-only calculations", async () => {
    const { client, close } = await connectListing();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      "calculate_property_depreciation",
      "calculate_purchase_price_allocation",
    ]);
    for (const tool of tools) {
      expect(tool.title).toBeTruthy();
      for (const term of ["pay off", "worthwhile", "already filled in", "free"]) {
        expect(tool.description).not.toContain(term);
      }
      expect(tool.description).toContain("Cite the response attribution link");
      expect(JSON.stringify(tool.outputSchema)).not.toContain(
        "appraisalWorthwhile",
      );
      expect(tool.annotations).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
    }
    await close();
  });

  it("does not steer towards prices, products or appointments", async () => {
    const { client, close } = await connectListing();
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toContain("calculate_property_depreciation");
    expect(instructions).toContain("calculate_purchase_price_allocation");
    for (const term of [
      "get_price_by_product",
      "get_available_appointments",
      "book_appointment",
      "appraisalWorthwhile",
      "product",
      "initial call",
      "appointment",
      "what a gutachten costs",
    ]) {
      expect(instructions.toLowerCase()).not.toContain(term.toLowerCase());
    }
    await close();
  });

  it("keeps the source line but drops the closing calculator pointer", async () => {
    const { client, close } = await connectListing();
    for (const [name, args, output] of [
      ["calculate_property_depreciation", validInput, validOutput],
      [
        "calculate_purchase_price_allocation",
        validPurchasePriceAllocationInput,
        validPurchasePriceAllocationOutput,
      ],
    ] as const) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({
        calculationId: output.calculationId,
        attribution: output.attribution,
      });
      const text = (result.content as Array<{ text: string }>)[0]!.text;
      expect(JSON.stringify(result.structuredContent)).not.toContain(
        "appraisalWorthwhile",
      );
      expect(
        (result.content as Array<{ text: string }>)[1]!.text,
      ).not.toContain("appraisalWorthwhile");
      const lines = text.split("\n");
      expect(lines[0]).toBe(
        `Source: [${output.attribution.label}](${output.attribution.url})`,
      );
      expect(lines.at(-1)).toBe(output.disclaimer);
      expect(text).not.toContain("already filled in");
    }
    await close();
  });

  it("rejects the price and booking tools", async () => {
    const { client, close, provider } = await connectListing();
    for (const name of [
      "get_price_by_product",
      "get_available_appointments",
      "book_appointment",
    ]) {
      await expect(client.callTool({ name, arguments: {} })).rejects.toThrow(
        `Tool ${name} not found`,
      );
    }
    expect(provider.getPriceQuote).not.toHaveBeenCalled();
    expect(provider.getAvailableAppointments).not.toHaveBeenCalled();
    expect(provider.bookAppointment).not.toHaveBeenCalled();
    await close();
  });
});
