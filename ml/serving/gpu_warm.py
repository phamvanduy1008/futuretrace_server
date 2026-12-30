"""
Giữ GPU nóng cho buổi demo / bảo vệ.

  python ml/serving/gpu_warm.py on      # bật GPU, chờ sẵn sàng; tự tắt sau 60 phút không có ai dùng
  python ml/serving/gpu_warm.py off     # trả về mức thường: tự tắt sau 20 phút không có ai dùng

Dùng scaledown_window (tối đa 60 phút) thay vì min_containers=1: nếu quên lệnh "off" thì GPU vẫn tự tắt.
Đọc MODAL_LLM_URL và MODAL_LLM_TOKEN từ .env của backend. Cần đăng nhập Modal trước (modal setup).
Thiết lập này mất khi deploy lại modal_app.py.
"""
import argparse
import pathlib
import time
import urllib.error
import urllib.request

import modal

DEMO_SECONDS = 60 * 60
NORMAL_SECONDS = 20 * 60


def read_env(name):
    path = pathlib.Path(__file__).resolve().parents[2] / ".env"
    for line in path.read_text(encoding="utf-8").splitlines():
        key, _, value = line.partition("=")
        if key.strip() == name:
            return value.strip().strip("\"'")
    raise SystemExit(f"Thiếu {name} trong .env")


def wait_ready(limit_seconds=600):
    url = read_env("MODAL_LLM_URL").rstrip("/") + "/health"
    request = urllib.request.Request(url, headers={"Authorization": f"Bearer {read_env('MODAL_LLM_TOKEN')}"})
    start = time.time()
    while time.time() - start < limit_seconds:
        try:
            with urllib.request.urlopen(request, timeout=300):
                print(f"GPU sẵn sàng sau {time.time() - start:.0f} giây.")
                return
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            time.sleep(3)
    raise SystemExit("GPU chưa sẵn sàng sau 10 phút. Xem log trên trang Modal.")


def main():
    parser = argparse.ArgumentParser(description="Giữ GPU nóng cho buổi demo")
    parser.add_argument("mode", choices=["on", "off"])
    mode = parser.parse_args().mode
    serve = modal.Function.from_name("futuretrace-llm", "serve")
    seconds = DEMO_SECONDS if mode == "on" else NORMAL_SECONDS
    serve.update_autoscaler(scaledown_window=seconds)
    print(f"GPU sẽ tự tắt sau {seconds // 60} phút không có ai dùng.")
    if mode == "on":
        print("Đang bật GPU, thường mất khoảng 3 phút...")
        wait_ready()


if __name__ == "__main__":
    main()
