"""Local YuNet/SFace processing. No camera frames are written to disk."""
import base64
import json
import pathlib
import sys

import cv2
import numpy as np


def analyze():
    models = pathlib.Path(__file__).resolve().parents[1] / "App_Data" / "face-models"
    payload = json.loads(sys.stdin.read(400_000))
    raw = base64.b64decode(payload["image"], validate=True)
    image = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if image is None or image.shape[:2] != (480, 640):
        return {"error": "Use a 640 by 480 camera frame."}
    detector = cv2.FaceDetectorYN.create(str(models / "yunet.onnx"), "", (640, 480), 0.9)
    _, faces = detector.detect(image)
    if faces is None or len(faces) != 1:
        return {"error": "Keep one face visible inside the camera."}
    face = faces[0]
    x, y, width, height = face[:4]
    if width < 100 or height < 100 or x < 8 or y < 8 or x + width > 632 or y + height > 472:
        return {"error": "Keep your whole face visible and move into the frame."}
    eyes = face[4:8].reshape(2, 2)
    eye_width = abs(float(eyes[1, 0] - eyes[0, 0]))
    if eye_width < 28:
        return {"error": "Look toward the camera with good lighting."}
    yaw = (float(face[8]) - float(eyes[:, 0].mean())) / eye_width
    if abs(float(eyes[1, 1] - eyes[0, 1])) / eye_width > 0.25:
        return {"error": "Keep your head upright."}
    recognizer = cv2.FaceRecognizerSF.create(str(models / "sface.onnx"), "")
    aligned = recognizer.alignCrop(image, face)
    if cv2.Laplacian(aligned, cv2.CV_64F).var() < 25:
        return {"error": "Hold still so the camera can capture a clear image."}
    feature = recognizer.feature(aligned).flatten()
    feature /= np.linalg.norm(feature)
    return {"embedding": feature.tolist(), "yaw": yaw, "width": float(width)}


try:
    cv2.setNumThreads(2)
    print(json.dumps(analyze()))
except Exception:
    print(json.dumps({"error": "Camera frame could not be processed. Try again."}))
