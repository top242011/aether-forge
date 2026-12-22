"""Debug Skeleton View. Draws on a mirrored copy of the camera image. Nothing is saved."""

import cv2

BONES = ((11, 12), (11, 13), (13, 15), (12, 14), (14, 16), (11, 23), (12, 24), (23, 24))
JOINTS = (0, 11, 12, 13, 14, 15, 16)
GREEN, RED, WHITE, AMBER, SHADOW = (120, 230, 120), (90, 90, 240), (240, 240, 240), (60, 190, 255), (40, 30, 30)


def draw(image, frame, message, values, fps):
    """Returns a new mirrored BGR image with the overlay."""
    height = image.shape[0]
    canvas = cv2.flip(image, 1)
    width = canvas.shape[1]

    def pixel(point):
        return int(width - point[0] * height), int(point[1] * height)

    def text(line, row, color=WHITE):
        for shift, col in ((1, SHADOW), (0, color)):
            origin = (10 + shift, 20 + row * 18 + shift)
            cv2.putText(canvas, line, origin, cv2.FONT_HERSHEY_SIMPLEX, 0.45, col, 1, cv2.LINE_AA)

    if frame.image:
        for a, b in BONES:
            cv2.line(canvas, pixel(frame.image[a]), pixel(frame.image[b]), AMBER, 2)
        for i in JOINTS:
            cv2.circle(canvas, pixel(frame.image[i]), 4, WHITE, -1)
    for hand in frame.hands:
        cv2.circle(canvas, pixel(hand.at), 10, GREEN, 2)

    aim = message["aim_dir"]
    centre = (width // 2, height // 2)
    tip = (int(centre[0] + aim[0] * height / 4), int(centre[1] - aim[1] * height / 4))
    cv2.arrowedLine(canvas, centre, tip, AMBER, 3, tipLength=0.2)

    text(f"{message['spell_pose']}  charge {message['charge']:.2f}  {fps:.0f} FPS", 0, AMBER)
    text("aim {:+.2f} {:+.2f} {:+.2f}".format(*aim) + ("" if message["tracking"] else "   NOT TRACKING"), 1)
    for row, (name, value, op, threshold, passed) in enumerate(values, start=2):
        text(f"{name}: {value:+.2f} {op} {threshold:+.2f}", row, GREEN if passed else RED)
    cv2.rectangle(canvas, (width - 16, height - int(message["charge"] * height)), (width - 4, height), GREEN, -1)
    return canvas
