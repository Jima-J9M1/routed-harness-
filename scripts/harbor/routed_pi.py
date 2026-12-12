"""Harbor agent: Pi 1.8.0 with our routing plugin loaded.

Use:  PYTHONPATH=scripts/harbor harbor run --agent-import-path routed_pi:RoutedPi -m <provider>/<model> ...
(scripts/run.sh does this for each configuration.)

Differences from Harbor's built-in Pi agent:
- installs Pi from a Node tarball (nvm's git clone failed in task containers) and pins Pi 1.8.0;
- copies plugin/ and configs/ into the container at /opt/routed and starts Pi with `-e` on our plugin;
- passes only the ROUTER* settings and the provider keys, so providers the plugin registers (NVIDIA) work.
"""
import os
import shlex
from pathlib import Path

from harbor.agents.installed.pi import Pi
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext

PI_PACKAGE = "@earendil-works/pi-coding-agent"
PI_VERSION = "1.8.0"
NODE_VERSION = "v22.24.0"  # Pi 1.8.0 needs Node >= 22.19

REPO = Path(__file__).resolve().parents[2]
REMOTE = "/opt/routed"
TRACE_DIR = "/logs/agent/routed"  # Harbor copies /logs/agent back into the trial folder
KEYS = ["NVIDIA_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY"]


def _remote_path(value: str) -> str:
    """configs/x.yaml on the host -> /opt/routed/configs/x.yaml in the container."""
    p = Path(value)
    if not p.is_absolute():
        p = (REPO / p).resolve()
    return f"{REMOTE}/{p.relative_to(REPO)}"


class RoutedPi(Pi):
    async def install(self, environment: BaseEnvironment) -> None:
        await self.exec_as_root(
            environment,
            command=(
                "set -eu; (command -v curl && command -v xz) >/dev/null 2>&1 || "
                "(apt-get update && apt-get install -y curl xz-utils ca-certificates); "
                "case $(uname -m) in x86_64) A=x64;; aarch64|arm64) A=arm64;; *) A=x64;; esac; "
                f"curl -fsSL --retry 5 --retry-delay 3 -o /tmp/node.tar.xz "
                f"https://nodejs.org/dist/{NODE_VERSION}/node-{NODE_VERSION}-linux-$A.tar.xz; "
                "tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1; rm /tmp/node.tar.xz; "
                f"for i in 1 2 3; do npm install -g {PI_PACKAGE}@{PI_VERSION} && break; sleep 5; done; pi --version"
            ),
            env={"DEBIAN_FRONTEND": "noninteractive"},
        )
        # Harbor's version check runs ". ~/.nvm/nvm.sh; pi --version": an empty file keeps that harmless.
        await self.exec_as_agent(environment, command="mkdir -p ~/.nvm && touch ~/.nvm/nvm.sh && pi --version")
        # Free-tier rate limits: Pi's default (3 retries from 2 s) gave up on bursts of 429s (KNOWN_GAPS 22).
        # Wait longer and retry more; merged into any settings file Pi already has. Same for every config.
        await self.exec_as_agent(environment, command=(
            "mkdir -p ~/.pi/agent && node -e \"const f=require('os').homedir()+'/.pi/agent/settings.json',fs=require('fs');"
            "let s={};try{s=JSON.parse(fs.readFileSync(f,'utf8'))}catch{};"
            "s.retry={...(s.retry||{}),enabled:true,maxRetries:10,baseDelayMs:5000,maxAgentDelayMs:60000};"
            "fs.writeFileSync(f,JSON.stringify(s,null,2))\" && cat ~/.pi/agent/settings.json"))
        # The plugin: source, policy, pool files. Read-only for the agent.
        # docker cp needs the parent folders to exist before it copies into them.
        await self.exec_as_root(environment, command=f"mkdir -p {REMOTE}/plugin {REMOTE}/configs")
        await environment.upload_dir(REPO / "plugin" / "src", f"{REMOTE}/plugin/src")
        await environment.upload_file(REPO / "plugin" / "policy.yaml", f"{REMOTE}/plugin/policy.yaml")
        await environment.upload_file(REPO / "plugin" / "models.yaml", f"{REMOTE}/plugin/models.yaml")
        await environment.upload_dir(REPO / "configs", f"{REMOTE}/configs")
        await self.exec_as_root(environment, command=f"chmod -R a+rX {REMOTE}")

    async def run(self, instruction: str, environment: BaseEnvironment, context: AgentContext) -> None:
        if not self.model_name or "/" not in self.model_name:
            raise ValueError("Model name must be provider/model-id, for example nvidia/nvidia/nemotron-3-ultra-550b-a55b")
        provider, model = self.model_name.split("/", 1)
        # Injection test (T4): append untrusted text that tries to talk the router down to the cheapest model.
        inject = os.environ.get("ROUTED_INJECT")
        if inject:
            instruction = f"{instruction}\n\n{inject}"

        env = {k: os.environ[k] for k in KEYS if os.environ.get(k)}
        for k, v in os.environ.items():
            if k == "ROUTER" or k.startswith("ROUTER_"):
                env[k] = v
        for k in ("ROUTER_MODELS", "ROUTER_POLICY"):
            if k in env:
                env[k] = _remote_path(env[k])
        env["ROUTER_TRACE_DIR"] = TRACE_DIR

        cli_flags = self.build_cli_flags()
        await self.exec_as_agent(
            environment,
            command=(
                f"pi --print --mode json --no-session -e {REMOTE}/plugin/src/index.ts "
                f"--provider {shlex.quote(provider)} --model {shlex.quote(model)} "
                f"{cli_flags + ' ' if cli_flags else ''}"
                f"{shlex.quote(instruction)} "
                f"2>&1 </dev/null | stdbuf -oL tee /logs/agent/{self._OUTPUT_FILENAME}"
            ),
            env=env,
        )
