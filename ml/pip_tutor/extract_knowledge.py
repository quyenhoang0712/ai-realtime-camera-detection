"""
Phase 1: Terminal Knowledge Extraction.
Reads the actual Softlab TypeScript source files as the single source of truth
(commandNames.ts, registry.ts, system.ts, pipCommands.ts) so PIP's training
pipeline never invents non-existent Softlab commands.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WEB_SRC = ROOT / "web" / "src"
OUT_PATH = Path(__file__).resolve().parent / "data" / "terminal_knowledge.json"


def extract_ts_string_array(text: str, export_name: str) -> list[str]:
    pattern = rf"export\s+const\s+{re.escape(export_name)}[^=]*=\s*\[(.*?)\]"
    match = re.search(pattern, text, flags=re.S)
    if not match:
        raise RuntimeError(f"Could not find array {export_name}")
    body = match.group(1)
    return re.findall(r"'([^']+)'", body)


def main() -> None:
    cmd_names_src = (WEB_SRC / "config" / "commandNames.ts").read_text(encoding="utf-8")
    top_level_commands = extract_ts_string_array(cmd_names_src, "TOP_LEVEL_COMMANDS")
    # Exclude hidden easter-egg command from public tutor targets
    public_commands = [c for c in top_level_commands if c != "secret"]

    pip_cmds_src = (WEB_SRC / "pip" / "commands" / "pipCommands.ts").read_text(encoding="utf-8")
    pip_subcommands = extract_ts_string_array(pip_cmds_src, "PIP_SUBCOMMANDS")

    # Include new Phase 8 tutor subcommands that will be registered in PIP_SUBCOMMANDS
    tutor_subcommands = [
        "tutor",
        "ask",
        "explain",
        "suggest",
        "lesson",
        "practice",
        "progress",
        "skills",
    ]
    all_pip_subcommands = list(dict.fromkeys([*pip_subcommands, *tutor_subcommands]))

    registry_src = (WEB_SRC / "rooms" / "registry.ts").read_text(encoding="utf-8")
    rooms = []
    for room_id, code, slug, status in re.findall(
        r"id:\s*'([^']+)',\s*code:\s*'([^']+)',\s*slug:\s*'([^']+)'.*?status:\s*'([^']+)'",
        registry_src,
        flags=re.S,
    ):
        rooms.append({"id": room_id, "code": code, "slug": slug, "status": status})

    knowledge = {
        "schema_version": "1.0.0",
        "source_files": [
            "web/src/config/commandNames.ts",
            "web/src/rooms/registry.ts",
            "web/src/pip/commands/pipCommands.ts",
        ],
        "public_top_level_commands": public_commands,
        "pip_subcommands": all_pip_subcommands,
        "rooms": rooms,
        "valid_target_commands": sorted(
            set(
                public_commands
                + [
                    "joinroom 01",
                    "joinroom workspace",
                    "cd workspace",
                    "enterroom 01",
                    "lang vi",
                    "lang en",
                    *[f"pip {sub}" for sub in all_pip_subcommands],
                ]
            )
        ),
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(knowledge, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(
        f"[Phase 1] Extracted {len(public_commands)} top-level commands, "
        f"{len(all_pip_subcommands)} pip subcommands, {len(rooms)} rooms -> {OUT_PATH}"
    )


if __name__ == "__main__":
    main()
