export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const sourceCurrency = String(req.query.sourceCurrency || "USD").toUpperCase();
  const targetCurrency = String(req.query.targetCurrency || "").toUpperCase();
  const amount = Number(req.query.amount || 0);

  if (!targetCurrency || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: "Missing or invalid query parameters" });
  }

  try {
    const quoteResponse = await fetch("https://api.transferwise.com/v3/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceCurrency,
        targetCurrency,
        sourceAmount: amount,
      }),
    });

    if (!quoteResponse.ok) {
      const errText = await quoteResponse.text();
      return res.status(quoteResponse.status).json({ error: "Wise quote request failed", details: errText });
    }

    const quote = await quoteResponse.json();
    const options = Array.isArray(quote.paymentOptions) ? quote.paymentOptions.filter((o) => !o.disabled) : [];
    const bestOption = options.sort((a, b) => Number(a?.fee?.total || Infinity) - Number(b?.fee?.total || Infinity))[0];
    const feeUsd = Number(bestOption?.fee?.total);

    if (!Number.isFinite(feeUsd)) {
      return res.status(502).json({ error: "Wise response missing usable fee option" });
    }

    return res.status(200).json({
      sourceCurrency,
      targetCurrency,
      amount,
      feeUsd,
      payIn: bestOption?.payIn || "",
      rate: Number(quote?.rate) || null,
      rateTimestamp: quote?.rateTimestamp || null,
      provider: "Wise",
    });
  } catch (error) {
    return res.status(500).json({ error: "Unexpected quote error", details: String(error?.message || error) });
  }
}
