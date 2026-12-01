/** Regular members independently hashed in the six upstream v1.13.8 archives. See docs/reviews/w391-diarize.md. */
export type DiarizeMember = readonly [path: string, bytes: number, sha256: string];
export const DIARIZE_MEMBERS: Readonly<Record<string, readonly DiarizeMember[]>> = {
  "sherpa-onnx-v1.13.8-linux-aarch64-shared-cpu.tar.bz2": [
    ["bin/sherpa-onnx-offline-speaker-diarization", 396880, "f37582ab18ef0681dee48584880023387fe67e2e9fb4b9bd0f8ce53441283ba4"],
    ["lib/libonnxruntime.so", 34606912, "cfc800d4438f15e8d9017521326776ca7117d8783cb847ccccc2fc61ac4d540f"],
    ["lib/libsherpa-onnx-c-api.so", 4613032, "11378e1aea169aecb59a4d41ca8da6f5ee4f3614c34a4b908dd78de7646a518d"],
    ["lib/libsherpa-onnx-cxx-api.so", 281200, "a4c49b9f8b81bd7e9df67655c7108e84e27d8a9ce57b138ea56bfdcbf0d7ec23"],
  ],
  "sherpa-onnx-v1.13.8-linux-x64-shared.tar.bz2": [
    ["bin/sherpa-onnx-offline-speaker-diarization", 497136, "fbb2a4d5db13cac4824f3a70e5a5d8f6f7765e39fa5aadbaed53885426a3ede1"],
    ["lib/libonnxruntime.so", 27026609, "4b3607aebd1784b26b6f9b20e4bd974c7ab8287043e4d095cb7d2cb40b5e566e"],
    ["lib/libsherpa-onnx-c-api.so", 5124192, "b8351ca1632571ac108adbb317bcc4bf7cfe84b72690e3017316b0da3e1e344f"],
    ["lib/libsherpa-onnx-cxx-api.so", 266056, "5d8d510368554b767d7cd8d024fa6ea439b63b66bb4c23d9d285fb7ed74f3880"],
  ],
  "sherpa-onnx-v1.13.8-osx-arm64-shared.tar.bz2": [
    ["bin/sherpa-onnx-offline-speaker-diarization", 405440, "e1170a93308867d8e343ac22a00b46b1d8e786c763c32a17caff07cf934ff66f"],
    ["lib/libonnxruntime.dylib", 28775120, "3567d114f7299d559993e536d605a6f46d7bc9d2542004accc80ee9bf5457f0b"],
    ["lib/libsherpa-onnx-c-api.dylib", 4172832, "ee098d8b419d49b92101cde3c970a333b361066eb2d79a11ab480a116552b908"],
    ["lib/libsherpa-onnx-cxx-api.dylib", 180176, "7d9529551bea7e63d795a6c8d02b746bca06c1ab3080f2f14698d945b6810c8d"],
  ],
  "sherpa-onnx-v1.13.8-osx-x64-shared.tar.bz2": [
    ["bin/sherpa-onnx-offline-speaker-diarization", 417840, "352327e790afad830ae5934c40b618a10c5941a272dd3dfda7cce3f13f9b82c3"],
    ["lib/libonnxruntime.dylib", 32315856, "2bf27180c09e6fd3f407c9ab25205ebf1ff95f2d53bfa35e35409b5849e0ac70"],
    ["lib/libsherpa-onnx-c-api.dylib", 4542656, "d32eb199b94c076afef9cfc42e445c581c0326a72fb2cfdfdc177ebacf9bf38f"],
    ["lib/libsherpa-onnx-cxx-api.dylib", 143920, "f6d8606fdaaf945b224da155b887cf552215c29bc66e8d2bf1115932a1443c59"],
  ],
  "sherpa-onnx-v1.13.8-win-arm64-shared-MT-Release.tar.bz2": [
    ["bin/onnxruntime.dll", 17635328, "968d081836cad9af537105f59e34d4997bca2ce6d78ff39d3e47660620e8a642"],
    ["bin/onnxruntime_providers_shared.dll", 104448, "05fb0cc694b0671db544e77c55c3736d13be850b8b4045145e982e072e6f938f"],
    ["bin/sherpa-onnx-offline-speaker-diarization.exe", 615936, "94daa356e0fc8ab6aa43589b98104f16bd9c385b54ba6b94b805df8aefcbee54"],
    ["lib/onnxruntime.dll", 17635328, "968d081836cad9af537105f59e34d4997bca2ce6d78ff39d3e47660620e8a642"],
    ["lib/onnxruntime_providers_shared.dll", 104448, "05fb0cc694b0671db544e77c55c3736d13be850b8b4045145e982e072e6f938f"],
    ["lib/sherpa-onnx-c-api.dll", 4584960, "48fc834012df0874d60282f0575705f133a1130b5a57cdcdcfb848fd42b47439"],
    ["lib/sherpa-onnx-cxx-api.dll", 244224, "e3c0ca4da4483d652c8cfca2241c3b869b74d13779c1295e636252c0cea95a37"],
  ],
  "sherpa-onnx-v1.13.8-win-x64-shared-MT-Release.tar.bz2": [
    ["bin/onnxruntime.dll", 17799168, "7f66f939a881baf4f46a2216496798edf4a1429878b646d12674aa62f27d8a25"],
    ["bin/onnxruntime_providers_shared.dll", 104960, "551d0e1fe4c227d8542314ba718d52f4379e0c7bfe729a37c59833a884e27b4d"],
    ["bin/sherpa-onnx-offline-speaker-diarization.exe", 651264, "053eb31b597d5b257759eaf4088948a0bb5988943ce518365c6558485feba72e"],
    ["lib/onnxruntime.dll", 17799168, "7f66f939a881baf4f46a2216496798edf4a1429878b646d12674aa62f27d8a25"],
    ["lib/onnxruntime_providers_shared.dll", 104960, "551d0e1fe4c227d8542314ba718d52f4379e0c7bfe729a37c59833a884e27b4d"],
    ["lib/sherpa-onnx-c-api.dll", 4605952, "300e0c88400903fc4cfc88be88a8ae587a24cc658653e0e1fd1c2b8dbbc68557"],
    ["lib/sherpa-onnx-cxx-api.dll", 259584, "02ca46060f65d7d50f3448e7e67e608b0547c9acb274cba2f5cc6936521352b0"],
  ],
};
