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
export OMP_NUM_THREADS=1
export OPENBLAS_NUM_THREADS=1
export MKL_NUM_THREADS=1

cd "${BIN_DIR}"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] crw_baa7Dmax_collector.py 시작 (python=${PYTHON_BIN})"
"${PYTHON_BIN}" "${BIN_DIR}/crw_baa7Dmax_collector.py"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] RtofsCollector.py 시작 (python=${PYTHON_BIN})"
"${PYTHON_BIN}" "${BIN_DIR}/RtofsCollector.py"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] RtofsCollector.py 정상 종료 -> 병렬 디코딩/변환 시작"
"${PYTHON_BIN}" "${BIN_DIR}/RtofsDiagToGribJson.py" &
PID_DIAG=$!
"${PYTHON_BIN}" "${BIN_DIR}/RtofsProgToGribJson.py" &
PID_PROG=$!
"${PYTHON_BIN}" "${BIN_DIR}/RtofsIceToGribJson.py" &
PID_ICE=$!

EXIT_CODE=0
for pid in "${PID_DIAG}" "${PID_PROG}" "${PID_ICE}" ; do
    if ! wait "${pid}"; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] 경고: PID ${pid} 작업이 비정상 종료되었습니다."
        EXIT_CODE=1
    fi
done

echo "[$(date '+%Y-%m-%d %H:%M:%S')] 병렬 스크립트 실행 종료 (exit_code=${EXIT_CODE})"
exit "${EXIT_CODE}"

