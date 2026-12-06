# Joy in ChatGPT

Connect a local Joy project to a private ChatGPT plugin in the workspace you choose. Use the plugin in a conversation with your signed-in ChatGPT account. The model runs in ChatGPT. Joy does not send model requests to the OpenAI API or need a model API key.

The local connector uses OpenAI Secure MCP Tunnel. Its runtime key authenticates the tunnel. The connector has no listening port, and it shares only the selected project's saved scenes and public canon with ChatGPT when it calls a tool. It honors Sanctuary mode and the book, chapter, and canon selections saved in the project. Secret and spoiler-marked canon, snapshots, and notes are excluded. The connector can read while Joy is open. Save in Joy before asking ChatGPT to read recent work.

## Connect from Windows

1. Sign into the intended ChatGPT account and switch to its Business, Enterprise, or Edu workspace. Check that you can create a private custom MCP plugin there. Keep the plugin private while testing.
2. In [OpenAI Platform tunnel settings](https://platform.openai.com/settings/organization/tunnels), create or select a tunnel and associate it with that ChatGPT workspace. Create a restricted runtime key with Tunnels Read and Use permissions. Download and extract the [official Windows tunnel client](https://github.com/openai/tunnel-client/releases/latest).
3. Install Node.js 22 or newer. Open PowerShell in the Joy repository and install the connector dependencies.

   ```powershell
   npm.cmd ci --prefix pioneer/chatgpt
   ```

4. Run the launcher with your project folder, tunnel ID, and the location of the extracted tunnel client. Paste the runtime key when PowerShell prompts for it. Leave the window running during discovery and tool calls.

   ```powershell
   .\pioneer\chatgpt\start.ps1 -Project "$env:USERPROFILE\Documents\Joy Sample" -TunnelId 'tunnel_your_id' -TunnelClient 'C:\Tools\tunnel-client\tunnel-client.exe'
   ```

5. In the intended ChatGPT workspace, open **Plugins → + → Add custom MCP server**. Enter a name such as **Joy**, choose **Tunnel**, and select the tunnel. Choose **No authentication** for the MCP server itself. Workspace and tunnel permissions control who can reach the private connection. Create and install the plugin for your account.
6. In a new ChatGPT conversation, type `@Joy` and select the installed plugin. Ask it to use **Search Joy** for a phrase in a saved test scene, then use **Read from Joy** to quote the matching sentence. Press **Ctrl+C** in PowerShell to disconnect.

The [custom MCP guide](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) explains workspace permissions. The [Secure MCP Tunnel guide](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) covers tunnel setup and connection troubleshooting.

## Local test

Run `npm.cmd test --prefix pioneer/chatgpt` from the Joy repository. It starts the same stdio server using a temporary project and exercises discovery, search, reading, and privacy controls. The test uses no OpenAI account or credentials.
