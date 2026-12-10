"""Harbor agent: Pi pinned to @earendil-works/pi-coding-agent@1.8.0.

Same as Harbor's built-in `pi` agent (harbor 0.6.1), but installs the current
package name at a pinned version. The router plugin is installed here later.

Run with:
  PYTHONPATH=scripts/harbor harbor run --agent-import-path routed_pi:RoutedPi ...
"""
from harbor.agents.installed.pi import Pi
from harbor.environments.base import BaseEnvironment

PI_PACKAGE = "@earendil-works/pi-coding-agent"
PI_VERSION = "1.8.0"


NODE_VERSION = "v22.24.0"


class RoutedPi(Pi):
    """Installs Node from the official tarball (no nvm, no git) with retries,
    so a flaky network does not fail the setup."""

    async def install(self, environment: BaseEnvironment) -> None:
        await self.exec_as_root(
            environment,
            command=(
                "set -eu; "
                "(command -v curl && command -v xz) >/dev/null 2>&1 || "
                "(apt-get update && apt-get install -y curl xz-utils ca-certificates); "
                "case $(uname -m) in x86_64) A=x64;; aarch64|arm64) A=arm64;; *) A=x64;; esac; "
                f"curl -fsSL --retry 5 --retry-delay 3 -o /tmp/node.tar.xz "
                f"https://nodejs.org/dist/{NODE_VERSION}/node-{NODE_VERSION}-linux-$A.tar.xz; "
                "tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1; "
                "rm /tmp/node.tar.xz; "
                f"for i in 1 2 3; do npm install -g {PI_PACKAGE}@{PI_VERSION} && break; sleep 5; done; "
                "pi --version"
            ),
            env={"DEBIAN_FRONTEND": "noninteractive"},
        )
        # Harbor's Pi.run() starts with ". ~/.nvm/nvm.sh;". Node is on PATH
        # already, so an empty file keeps that line harmless.
        await self.exec_as_agent(
            environment,
            command="mkdir -p ~/.nvm && touch ~/.nvm/nvm.sh && pi --version",
        )
