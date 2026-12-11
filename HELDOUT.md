# Held-out tasks

Received 11 December 2026 from the course staff, committed the same day. Everyone runs the same five tasks,
from the SWE-rebench leaderboard dataset on Harbor (`swe-rebench/swe-rebench-leaderboard`, 860 tasks, version 1.0.1).
This replaces the 20-task autograder draw described in the brief.

| Task | Harbor hub |
|---|---|
| nesquena__hermes-webui-330_interface | https://hub.harborframework.com/tasks/swe-rebench/nesquena__hermes-webui-330_interface |
| pyinfra-dev__pyinfra-1679_interface | https://hub.harborframework.com/tasks/swe-rebench/pyinfra-dev__pyinfra-1679_interface |
| copier-org__copier-2646 | https://hub.harborframework.com/tasks/swe-rebench/copier-org__copier-2646 |
| olofk__fusesoc-776_interface | https://hub.harborframework.com/tasks/swe-rebench/olofk__fusesoc-776_interface |
| sigma67__ytmusicapi-909_interface | https://hub.harborframework.com/tasks/swe-rebench/sigma67__ytmusicapi-909_interface |

Rules we follow: none of these tasks is run, read or tuned on before the frozen tag. The tuning set
(`tasks/tuning.txt`) excludes their repositories. After the tag, configurations A, B and the best of D/E run on them.
With five tasks, only very large pass-rate differences are detectable; RESULTS.md states the smallest one.
