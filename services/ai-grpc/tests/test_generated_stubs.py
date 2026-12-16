def test_generated_stubs_import():
    from ai_grpc.generated import ai_pb2, ai_pb2_grpc

    req = ai_pb2.GenerateRequest(prompt="hi")
    assert req.prompt == "hi"
    assert hasattr(ai_pb2_grpc, "AiServiceStub")
