# Models

Put a trained detector here (or anywhere) with a JSON file of the same name
that says how it wants its input. `hag_cnn.onnx` is an example of the format:
a small convolution network with hand-set weights (vehicle-sized block of
returns 0.8 to 3.5 m above the ground). It is not trained and is there to show
the slot working; `tools/make_example_model.py` rebuilds it.

```bash
python -m bhunetra detect points.las --model examples/models/hag_cnn.onnx --truth truth.csv
```

Exporting a trained model:

* PyTorch: `torch.onnx.export(net, torch.zeros(1, C, 16, 16), "my_cnn.onnx", input_names=["x"], dynamic_axes={"x": {0: "n"}})`,
  or `torch.jit.script(net).save("my_cnn.pt")`
* Keras: `model.save("my_cnn.keras")` (set `"layout": "NHWC"` in the JSON)
* MATLAB: `exportONNXNetwork(net, "my_cnn.onnx")`, or use the network directly with `bhunetra.detect`
