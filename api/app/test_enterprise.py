"""项目二本地样例的口径、权限与会话回归。"""
import os
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app import enterprise


class EnterpriseTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        os.environ["LX_DB"] = str(Path(self.temp.name) / "test.db")
        self.client = TestClient(app)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)
        from app import db
        with db._LOCK:
            db._CON.close()
            db._CON = None
            db._READY = False
        del os.environ["LX_DB"]
        self.temp.cleanup()

    def call(self, path, user="chen", **kwargs):
        return self.client.get(path, headers={"X-Demo-User": user}, **kwargs)

    def test_reproducible_switch_and_history(self):
        self.assertEqual(enterprise.classify("德国站退款怎么算"), "enterprise")
        self.assertEqual(enterprise.classify("德国站退款怎么写"), "clarify")
        self.assertEqual(enterprise.classify("做德国站 Listing"), "product")
        response = self.client.post("/v1/enterprise/conversations", json={"text": "A 店昨天成功退款多少单？"})
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        cid = data["conversation"]["id"]
        first = data["messages"][-1]["payload"]
        self.assertEqual(first["chart"][0]["value"], 2)
        self.assertEqual(first["chart"][1]["value"], 3)
        self.assertEqual(len(first["details"]), 4)
        self.assertEqual(first["query"]["params"], ["A店", "2026-06-18", "2026-06-19", enterprise.CLOCK])
        self.assertEqual({r["order_id"] for r in first["details"]}, {"A101", "A102", "A103"})
        self.assertEqual(sum(r["order_id"] == "A101" for r in first["details"]), 2)
        second = self.client.post(f"/v1/enterprise/conversations/{cid}/messages", json={"text": "只看成功流水呢"}).json()["messages"][-1]["payload"]
        self.assertEqual(second["chart"][1]["value"], 4)
        self.assertEqual(second["chart"][0]["value"], 2)
        self.assertEqual(second["metric"], "flows")
        self.assertEqual(self.call(f"/v1/enterprise/conversations/{cid}").json()["messages"][-1]["payload"]["metric"], "flows")
        from app import db
        with db._LOCK:
            db._CON.close(); db._CON = None; db._READY = False
        self.assertEqual(self.call(f"/v1/enterprise/conversations/{cid}").json()["messages"][-1]["payload"]["chart"][1]["value"], 4)
        self.assertEqual(self.call(f"/v1/enterprise/conversations/{cid}", "lin").status_code, 404)
        doc = first["citations"][0]
        self.assertEqual(self.call(f"/v1/enterprise/sources/{doc['id']}/{doc['version']}/{doc['section']}").status_code, 200)
        self.assertEqual(self.call(f"/v1/enterprise/sources/{doc['id']}/v999/{doc['section']}").status_code, 404)

    def test_summary_role_no_order_ids_and_scope(self):
        response = self.client.post("/v1/enterprise/conversations", headers={"X-Demo-User": "zhao"}, json={"text": "A 店昨天退款多少单"})
        self.assertEqual(response.status_code, 200, response.text)
        cid = response.json()["conversation"]["id"]
        self.assertNotIn("A101", response.text)
        self.assertNotIn("details", response.json()["messages"][-1]["payload"])
        self.assertNotIn("A101", self.call(f"/v1/enterprise/conversations/{cid}", "zhao").text)
        self.assertEqual(self.call(f"/v1/enterprise/conversations/{cid}", "chen").status_code, 404)
        self.assertEqual(self.client.post("/v1/enterprise/conversations", json={"store": "B店", "text": "昨天退款多少单"}).status_code, 403)
        self.assertEqual(self.client.post(f"/v1/enterprise/conversations/{cid}/messages", headers={"X-Demo-User": "zhao"}, json={"text": "C店退款多少单"}).status_code, 403)
        self.assertEqual(self.client.post(f"/v1/enterprise/conversations/{cid}/messages", headers={"X-Demo-User": "zhao"}, json={"text": "B店退款多少单"}).status_code, 403)
        self.assertEqual(self.client.post("/v1/enterprise/conversations", headers={"X-Demo-User": "lin"}, json={"text": "A 店退款"}).status_code, 403)

    def test_rule_and_incomplete_or_empty_day(self):
        result = self.client.post("/v1/enterprise/conversations", json={"text": "德国站退款怎么算"}).json()["messages"][-1]["payload"]
        self.assertIn("运营日报指标说明", result["answer"])
        self.assertNotIn("chart", result)
        incomplete = self.client.post("/v1/enterprise/conversations", json={"text": "A 店 6/19 退款多少单"}).json()["messages"][-1]["payload"]
        self.assertIsNone(incomplete["chart"][1]["value"])
        self.assertIn("不计算差值", incomplete["answer"])
        empty = self.client.post("/v1/enterprise/conversations", json={"text": "A 店 6/16 退款多少单"}).json()["messages"][-1]["payload"]
        self.assertEqual(empty["chart"][1]["value"], 0)
        self.assertEqual(empty["chart"][1]["state"], "已更新")
        self.assertEqual(self.client.post("/v1/enterprise/conversations", json={"text": "A 店退款多少单"}).json()["messages"][-1]["payload"]["answer"][:4], "请明确要")


if __name__ == "__main__":
    unittest.main()
