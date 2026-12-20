"""Writes examples/models/hag_cnn.onnx: a small hand-set convolution network that scores a
16 x 16 window (0.5 m cells) of height above ground for a vehicle-sized block of low returns.

It is not trained. It is there to show the model slot working end to end (ONNX in,
detections and P_d out); a trained CNN goes in the same way, with its own JSON spec.
Needs: pip install onnx
"""
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

out = Path(__file__).resolve().parent.parent / "examples" / "models"
out.mkdir(parents=True, exist_ok=True)


def const(name, a):
    return numpy_helper.from_array(np.asarray(a, np.float32), name)


# layer 1: cells 0.8-3.5 m above ground (vehicle body) -> 1, others -> 0
# layer 2: 9 x 5 cell box filter = a 4.5 x 2.5 m footprint, both orientations; max of the two
# layer 3: score = sigmoid(12 (fill - 0.45)) at the window centre
k1 = np.ones((1, 1, 9, 5), np.float32) / 45
k2 = np.ones((1, 1, 5, 9), np.float32) / 45
nodes = [
    helper.make_node("Sub", ["x", "lo"], ["a"]), helper.make_node("Mul", ["a", "gain"], ["b"]),
    helper.make_node("Clip", ["b", "zero", "one"], ["c"]),
    helper.make_node("Sub", ["hi", "x"], ["d"]), helper.make_node("Mul", ["d", "gain"], ["e"]),
    helper.make_node("Clip", ["e", "zero", "one"], ["f"]), helper.make_node("Mul", ["c", "f"], ["body"]),
    helper.make_node("Conv", ["body", "k1"], ["v"], pads=[4, 2, 4, 2]),
    helper.make_node("Conv", ["body", "k2"], ["h"], pads=[2, 4, 2, 4]),
    helper.make_node("Max", ["v", "h"], ["fill"]),
    helper.make_node("Slice", ["fill", "s0", "s1", "ax"], ["mid"]),
    helper.make_node("ReduceMax", ["mid"], ["m"], keepdims=0, axes=[1, 2, 3]),
    helper.make_node("Sub", ["m", "bias"], ["g"]), helper.make_node("Mul", ["g", "slope"], ["z"]),
    helper.make_node("Sigmoid", ["z"], ["s"]), helper.make_node("Unsqueeze", ["s", "one_ax"], ["score"]),
]
inits = [const("lo", 0.8), const("hi", 3.5), const("gain", 4.0), const("zero", 0.0), const("one", 1.0),
         const("k1", k1), const("k2", k2), const("bias", 0.45), const("slope", 12.0),
         numpy_helper.from_array(np.array([6, 6], np.int64), "s0"), numpy_helper.from_array(np.array([10, 10], np.int64), "s1"),
         numpy_helper.from_array(np.array([2, 3], np.int64), "ax"), numpy_helper.from_array(np.array([1], np.int64), "one_ax")]
graph = helper.make_graph(nodes, "hag_cnn", [helper.make_tensor_value_info("x", TensorProto.FLOAT, ["n", 1, 16, 16])],
                          [helper.make_tensor_value_info("score", TensorProto.FLOAT, ["n", 1])], inits)
model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 13)], producer_name="bhunetra")
model.ir_version = 8  # readable by onnxruntime and MATLAB importers from 2021 on
onnx.checker.check_model(model)
onnx.save(model, out / "hag_cnn.onnx")
(out / "hag_cnn.json").write_text('{\n  "channels": ["hag"],\n  "cell": 0.5,\n  "chip": 16,\n  "stride": 2,\n'
                                  '  "layout": "NCHW",\n  "output": "score",\n  "threshold": 0.5,\n  "min_gap": 4.0\n}\n')
print("wrote", out / "hag_cnn.onnx")
