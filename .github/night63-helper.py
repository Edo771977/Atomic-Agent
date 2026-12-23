import os,subprocess,json
report=os.path.join(os.environ["RUNNER_TEMP"],"helper.json")
p=subprocess.run(["node","node_modules/vitest/vitest.mjs","run","src/tools/browser/macos-chrome-session.test.ts","--reporter=json","--outputFile",report],capture_output=True)
data=json.load(open(report))
print("HELPER",p.returncode,data["numPassedTests"],data["numFailedTests"],flush=True)
for test in data["testResults"]:
    for a in test["assertionResults"]:
        if a["status"]!="passed":
            print("CATEGORY",next((k for k in ("timed out","exited before","expected","ENOENT","EACCES","EPERM","ENOTEMPTY","did not become ready") if k in str(a["failureMessages"])),"other"))
raise SystemExit(p.returncode or int(data["numPassedTests"]!=40))
