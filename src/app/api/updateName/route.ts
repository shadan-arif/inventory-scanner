import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { catapultHttpsAgent } from "@/lib/catapultAgent";

export async function POST(request: NextRequest) {
  // [TIMING LOG] Track total route duration
  const routeStart = Date.now();
  try {
    const body = await request.json();

    const headerBaseUrl = request.headers.get("x-base-url");
    const headerApiKey = request.headers.get("x-api-key");
    const headerParams = request.headers.get("x-params");

    const baseUrl = headerBaseUrl || "https://25deb.catapultweboffice.com";
    const apiKey = headerApiKey || "TYKJEJ1TPY2G82C2REG1UWUE0GV2JK4F";

    if (!baseUrl || !apiKey) {
      return NextResponse.json(
        { error: "Server configuration error setup" },
        { status: 500 }
      );
    }

    const parsedParams = headerParams ? new URLSearchParams(headerParams) : new URLSearchParams({ batch: "1" });
    parsedParams.set("apikey", apiKey);

    // [TIMING LOG] Track upstream Catapult request duration
    const catapultStart = Date.now();
    const response = await axios.post(
      `${baseUrl}/api/batch/itemMaintenance?${parsedParams.toString()}`,
      body,
      { httpsAgent: catapultHttpsAgent }
    );
    // [TIMING LOG] Log Catapult + total server timing
    const catapultMs = Date.now() - catapultStart;
    const totalMs = Date.now() - routeStart;
    console.log(`[Timing] POST /api/updateName -> ${response.status} | catapult: ${catapultMs}ms | total: ${totalMs}ms`);

    return NextResponse.json(response.data);
  } catch (error) {
    // [TIMING LOG] Log server timing on error
    const totalMs = Date.now() - routeStart;
    if (axios.isAxiosError(error)) {
      console.error(`[Timing] POST /api/updateName FAILED (${totalMs}ms):`, error.response?.data || error.message);
      return NextResponse.json(
        { error: "Failed to update item name" },
        { status: error.response?.status || 500 }
      );
    }
    console.error(`[Timing] POST /api/updateName FAILED (${totalMs}ms):`, (error as Error).message);
    return NextResponse.json(
      { error: "Failed to update item name" },
      { status: 500 }
    );
  }
}
