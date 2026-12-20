# Tally Read MCP

A standalone TallyPrime MCP server for financial reads and MIS analysis. Includes **39 tools**: 32 extracted readers/cache tools, six MIS readers and company discovery. Every reader accepts `companyName` for request-scoped selection. No voucher/master writers, write preview/confirmation, global company switching or period-setting tools are registered or bundled.

Tally exports use **HTTP POST carrying read-only XML**. “Read-only/GET” describes the operation, not the HTTP verb. MCP also requires POST for tool calls. The gateway rejects Import, Execute, Action, Function and mutation payloads before network transmission. Analysis syncs write only to a private in-memory SQL cache; they never change Tally records.

## Install on another PC

Requirements: Node.js 22 or newer, Git, and a running TallyPrime company with its HTTP/XML gateway enabled (normally port 9000).

```sh
git clone https://github.com/morton07ai-lab/tally-read-mcp.git
cd tally-read-mcp
npm ci
npm run build
```

Copy `.env.example` to `.env` and set `TALLY_URL` to the gateway reachable from that PC. Leave `TALLY_COMPANY` unset for multi-company analysis; optionally set it to restrict/default reads to one exact loaded company. Never commit `.env`. For local use, keep the gateway and MCP HTTP listener on loopback. The server uses ordinary dates in any licensed or educational installation. Educational mode may restrict the dates on which fixtures can be entered; readers contain no educational-mode assumptions.

## Local MCP clients

Configure any stdio MCP client, substituting your actual clone path:

```json
{
  "mcpServers": {
    "tally-read": {
      "command": "node",
      "args": ["C:\\path\\tally-read-mcp\\dist\\index.js"],
      "env": {
        "TALLY_URL": "http://127.0.0.1:9000"
      }
    }
  }
}
```

The client environment is explicit; this direct Node command does not load `.env`. `npm start` and `npm run start:http` load an optional `.env` from the project directory. Keep the original write-capable server as a separate client connection when writes are needed.

## ChatGPT / remote HTTP

Run `npm run start:http` to serve Streamable HTTP at `http://127.0.0.1:3001/mcp`. For a remote client, put this endpoint behind an HTTPS reverse proxy/tunnel. ChatGPT cannot reach `localhost` on your PC directly. Configure the client with the public HTTPS `/mcp` URL and authentication supported by that client. This project supports a bearer token via `MCP_BEARER_TOKEN`; it does **not** bundle OAuth discovery or an authorization server. A ChatGPT workspace requiring OAuth needs an OAuth-capable gateway in front of this server. Clone/install alone does not provision public HTTPS or that gateway.

Set `MCP_BEARER_TOKEN` for remote access, including when a tunnel forwards to loopback. A non-loopback `HOST` requires a token. Supply `Authorization: Bearer ...` on all HTTP requests. Browser Origin requests are refused. Each request uses a stateless MCP transport; company caches stay separate inside the process and calls are serialized. Use separate protected processes for unrelated users; company selection is not user authorization.

## ChatGPT MIS workflow

1. Call `get_companies`, resolve the user's company, and pass its exact `companyName` to every following call. Confirm `meta.company` using `get_company_info` / `get_health_check`.
2. Call `sync_to_sql`, then sync voucher headers, items and ledger lines for monthly/quarterly slices, always with the same `companyName`.
3. Call `get_mis_extract_status` for that company to inspect actual successful slices and freshness. Each company has its own cache and history; all caches vanish on restart. Company selection leaves Tally's UI-current company unchanged. See [multi-company behavior](docs/MULTI_COMPANY.md).
4. Use `query_sql` for month/customer/item totals; it runs a SELECT inside a database read-only transaction. Compare with the corresponding Tally reports.
5. Use `get_voucher_detail` with a GUID for drill-down, `get_outstanding_bills_detail` for pending bills, and `get_voucher_links` for source order/tracking references.

Do not join both item and ledger detail tables without aggregation first: both have many rows per voucher. Ledger amounts use negative debits/positive credits; inventory quantities need direction handling. Invoice total is not automatically net revenue. Order-class vouchers are excluded from the accounting header cache; they remain visible in `get_vouchers`. See [tool catalog](docs/TOOLS.md), [schemas](docs/tool-schemas.json), [test results](docs/TOOL_TEST_REPORT.md), and [limits](docs/LIMITATIONS.md).

## Verification

```sh
npm run build
npm test
npm run test:live
npm run test:companies
```

The live test is read-only. Its golden checks expect the explicitly authorized simulated fixtures described in the test report; it does not create them. An unrelated company's records need their own expected values. `TEST_FROM`/`TEST_TO` select the date range. Raw test responses stay in ignored `.local/`. The fixture-posting script was kept outside this project and is not distributed.

Based on the original PNPC Tally MCP reader implementations, under the included ISC license. The original project is unchanged.

For a complete Claude installation and MIS operating prompt, copy [CLAUDE_SETUP_AND_MIS_PROMPT.md](CLAUDE_SETUP_AND_MIS_PROMPT.md). The two relevant historical audit/research notes are bundled in [research/](research/README.md).
