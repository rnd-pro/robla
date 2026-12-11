# Avatar builds

Build scripts of the published characters and the tools they share (`tools/`). A character's sources (master,
candidates, layers, workspace) stay in a local folder outside Git, such as `tmp/avatar-<id>/`; only finished assets
are committed.

## Agent-built characters

An agent builds a character on its own and a person reviews the finished avatar. The team's route, with the tools
it may use and what each costs:

- Orchestrator: Claude Code CLI on the team's claude.ai subscription. It works on the folder through the open
  editor over MCP and decides when to generate, evaluate and iterate. `claude auth status` shows `authMethod:
  claude.ai`; without `ANTHROPIC_API_KEY` in the environment the session reports `apiKeySource: none`. The cost
  Claude Code prints (`total_cost_usd`) is an estimate at API list prices, not a charge on the subscription.
- Editor: `robla avatar-editor <folder>` or the desktop app (`desktop/`), and the MCP bridge in the orchestrator's
  configuration: `{"mcpServers": {"robla": {"command": "node", "args": ["<robla>/bin/robla.js", "avatar-editor-mcp",
  "<folder>"]}}}` with `--strict-mcp-config`.
- Images: Codex CLI with the team's ChatGPT login and the model `gpt-6-luna` (Codex's own id for GPT-6 Luna; the
  configured default model is not used). One image per dispatch, at most 3 at a time, the prompt before `-i`
  (which takes several files), stdin closed:
  `codex exec -m gpt-6-luna -C <folder> --skip-git-repo-check -s workspace-write "<task>" -i <input.png> < /dev/null > <folder>/codex-<step>.log 2>&1`.
  An HTTP 429 `usage_limit_reached` in the log means the plan's quota is used up: stop generating and report when
  it resets.
- Voice: only `google/gemini-2.5-pro-tts` through OpenRouter, with `tools/speak.mjs` (it pays only with `--send`,
  stops when the key's limit is nearly used and prints the key's usage). The key comes from the macOS Keychain into
  `OPENROUTER_API_KEY` for that command only and is never printed. All lines of a character in one take keep its
  voice consistent.
- No other paid call: no other model, image service or API, and no speech recognition (`robla align` uses a paid
  OpenRouter model, so aligned narration needs the owner's approval).
- Processes: the agent stops only the processes it started, by their pid; it never kills by name or pattern
  (`pkill`, `killall`), since other work on the machine runs the same programs.
- The owner's decisions stay the owner's: the agent proposes waivers and sets S7 to `AWAITING_OWNER`.

`agent-brief.md` is the brief for such a run (`claude -p "$(cat brief.md)" --model sonnet --mcp-config mcp.json
--strict-mcp-config ...`): copy it next to the run and fill in its placeholders.
