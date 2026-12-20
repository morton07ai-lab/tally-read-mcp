# Tally and MIS research

These two notes document the original 87-tool mixed read/write server audit and the subsequent MIS design discussion. They are historical research, not the tool manifest of this repository. This standalone server currently exposes **39 read/cache tools**. Use the current [catalog](../docs/TOOLS.md), [schemas](../docs/tool-schemas.json), [test report](../docs/TOOL_TEST_REPORT.md) and [limitations](../docs/LIMITATIONS.md) to determine implemented behavior. Proposed tools in research are not automatically available.

- [Original capability audit](Tally_ChatGPT_MCP_87_Tool_Capability_Audit.md)
- [Extraction and MIS research, including current/improved deliverable tables](Tally_Data_Extraction_and_MIS_for_ChatGPT_MCP.md)

References to the original `tally-morton` source in these historical documents refer to a separate project and are not dependencies of this clone. Only these two relevant research notes are bundled; unrelated workspace research and company data are excluded. The test company name has been redacted from the research copy.

Multi-company selection is implemented in version 0.2.0; see [MULTI_COMPANY.md](../docs/MULTI_COMPANY.md) for current behavior.
