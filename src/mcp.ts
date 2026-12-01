// `zpi-sdk/mcp`: a client for Zapi's remote MCP server. Not part of the root bundle.
export { createMcpClient, PROTOCOL_VERSION, ZpiMcpError } from "./mcp/client";
export type { McpClient, McpTool, McpToolResult } from "./mcp/client";
