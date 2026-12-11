#!/bin/zsh
set -euo pipefail

BIN_DIR="/Users/unchil/AndroidStudioProjects/earth/public/bin"
CONDA_ENV_BIN="/Users/unchil/miniconda3/envs/ocean_env/bin"
PYTHON_BIN="${CONDA_ENV_BIN}/python"

# Miniconda / Conda 설치 경로가 다를 경우 대비 폴백
if [[ ! -x "${PYTHON_BIN}" ]]; then
    CONDA_BASE="$(conda info --base 2>/dev/null || true)"
    if [[ -n "${CONDA_BASE}" && -x "${CONDA_BASE}/envs/ocean_env/bin/python" ]]; then
        PYTHON_BIN="${CONDA_BASE}/envs/ocean_env/bin/python"
        CONDA_ENV_BIN="${CONDA_BASE}/envs/ocean_env/bin"
    fi
fi

export PATH="${CONDA_ENV_BIN}:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

cd "${BIN_DIR}"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] cfs_flx_collector.py 시작 (python=${PYTHON_BIN})"
"${PYTHON_BIN}" "${BIN_DIR}/cfs_flx_collector.py"


echo "[$(date '+%Y-%m-%d %H:%M:%S')] cfs_flx_collector.py 정상 종료"

exit 0

