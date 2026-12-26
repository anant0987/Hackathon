import base64
import datetime
import http.cookiejar
import json
import os
import secrets
import unittest
import urllib.error
import urllib.request
import uuid

SERVER_PORT = int(os.environ.get("CIVICPULSE_PORT", "8080"))
SERVER_BASE = f"http://127.0.0.1:{SERVER_PORT}"


class ApiClient:
    def __init__(self):
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        self.csrf_token = ""

    def request(self, path, method="GET", payload=None, include_csrf=True):
        headers = {}
        data = None
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if include_csrf and method not in ("GET", "HEAD"):
            headers["X-CSRF-Token"] = self.csrf_token
            headers["Origin"] = SERVER_BASE
        request = urllib.request.Request(
            f"{SERVER_BASE}{path}",
            data=data,
            headers=headers,
            method=method,
        )
        return self.opener.open(request, timeout=8)

    def json_request(self, path, method="GET", payload=None, include_csrf=True):
        with self.request(path, method, payload, include_csrf) as response:
            return response.getcode(), json.loads(response.read().decode("utf-8"))

    def register(self, email, display_name, password):
        status, result = self.json_request(
            "/api/auth/register",
            "POST",
            {"email": email, "display_name": display_name, "password": password},
            include_csrf=False,
        )
        self.csrf_token = result["csrf_token"]
        return status, result["user"]

    def login(self, email, password):
        status, result = self.json_request(
            "/api/auth/login",
            "POST",
            {"email": email, "password": password},
            include_csrf=False,
        )
        self.csrf_token = result["csrf_token"]
        return status, result["user"]


class TestAuthenticationAndPrivacy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.admin = ApiClient()
        admin_email = os.environ.get("CIVICPULSE_TEST_ADMIN_EMAIL") or os.environ.get(
            "CIVICPULSE_BOOTSTRAP_ADMIN_EMAIL"
        )
        admin_password = os.environ.get("CIVICPULSE_TEST_ADMIN_PASSWORD") or os.environ.get(
            "CIVICPULSE_BOOTSTRAP_ADMIN_PASSWORD"
        )
        if not admin_email or not admin_password:
            raise RuntimeError("Set the bootstrap or test admin credentials before running privacy tests.")
        cls.admin.login(admin_email, admin_password)

        marker = uuid.uuid4().hex
        cls.citizen_a_password = secrets.token_urlsafe(24)
        cls.citizen_b_password = secrets.token_urlsafe(24)
        cls.employee_password = secrets.token_urlsafe(24)
        cls.citizen_a_email = f"citizen-a-{marker}@example.test"
        cls.citizen_b_email = f"citizen-b-{marker}@example.test"
        cls.employee_email = f"engineer-{marker}@example.test"
        cls.citizen_a = ApiClient()
        cls.citizen_b = ApiClient()
        cls.employee = ApiClient()
        cls.citizen_a.register(cls.citizen_a_email, "Citizen One", cls.citizen_a_password)
        cls.citizen_b.register(cls.citizen_b_email, "Citizen Two", cls.citizen_b_password)

        _, employee = cls.admin.json_request(
            "/api/users",
            "POST",
            {
                "display_name": "Test Engineer",
                "email": cls.employee_email,
                "password": cls.employee_password,
                "role": "employee",
            },
        )
        cls.employee.login(cls.employee_email, cls.employee_password)

        cls.report_a_id = f"PRIVACY-A-{marker}"
        _, report_a = cls.citizen_a.json_request(
            "/api/reports",
            "POST",
            {
                "id": cls.report_a_id,
                "title": "Citizen one report",
                "description": "Owned by citizen one.",
                "district": "Ramban",
                "coordinates": [33.257, 75.241],
                "citizen_name": "Spoofed Name",
                "reporter_email": "someone-else@example.test",
                "assigned_to": "Spoofed Department",
            },
        )
        cls.report_a_id = report_a["report"]["id"]

        cls.report_b_type = f"Privacy test {marker}"
        detected_at = datetime.datetime.now(datetime.timezone.utc).isoformat()
        photo_data = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff\xd9").decode("ascii")
        _, report_b = cls.citizen_b.json_request(
            "/api/reports",
            "POST",
            {
                "title": "Citizen two automatic report",
                "description": "Private road incident and photo.",
                "district": "Ramban",
                "type": cls.report_b_type,
                "auto_detected": True,
                "detected_at": detected_at,
                "coordinates": [0.1234, 0.4567],
                "location_accuracy_m": 5,
                "photo_data_url": photo_data,
                "photo_detection": {"signal_score": 80, "label": "test", "analyzed_at": detected_at},
            },
        )
        cls.report_b_id = report_b["report"]["id"]
        cls.report_b_photo = report_b["report"]["photo_url"]

    def test_reports_require_authentication(self):
        for path in ("/api/reports", "/citizen.html"):
            request = urllib.request.Request(f"{SERVER_BASE}{path}")
            with self.assertRaises(urllib.error.HTTPError) as error:
                urllib.request.urlopen(request, timeout=5)
            self.assertEqual(error.exception.code, 401)
            error.exception.close()

    def test_citizens_only_receive_owned_reports_and_server_sets_identity(self):
        _, citizen_a_data = self.citizen_a.json_request("/api/reports")
        citizen_a_ids = {report["id"] for report in citizen_a_data["reports"]}
        self.assertIn(self.report_a_id, citizen_a_ids)
        self.assertNotIn(self.report_b_id, citizen_a_ids)
        self.assertNotIn("JK-PWD-2026-1042", citizen_a_ids)
        own_report = next(report for report in citizen_a_data["reports"] if report["id"] == self.report_a_id)
        self.assertEqual(own_report["citizen_name"], "Citizen One")
        self.assertNotIn("reporter_email", own_report)
        self.assertNotIn("owner_user_id", own_report)

        _, employee_data = self.employee.json_request("/api/reports")
        employee_reports = {report["id"]: report for report in employee_data["reports"]}
        self.assertIn(self.report_a_id, employee_reports)
        self.assertIn(self.report_b_id, employee_reports)
        self.assertIn("JK-PWD-2026-1042", employee_reports)
        self.assertEqual(employee_reports[self.report_a_id]["reporter_email"], self.citizen_a_email)
        self.assertEqual(employee_reports[self.report_a_id]["citizen_name"], "Citizen One")
        self.assertNotEqual(employee_reports[self.report_a_id]["assigned_to"], "Spoofed Department")
        self.assertNotIn("password_hash", employee_reports[self.report_a_id])

    def test_photo_and_mutation_ownership_are_enforced(self):
        with self.assertRaises(urllib.error.HTTPError) as photo_error:
            self.citizen_a.request(self.report_b_photo)
        self.assertEqual(photo_error.exception.code, 403)
        photo_error.exception.close()

        with self.citizen_b.request(self.report_b_photo) as photo:
            self.assertEqual(photo.getcode(), 200)
            self.assertTrue(photo.read().startswith(b"\xff\xd8\xff"))

        with self.assertRaises(urllib.error.HTTPError) as update_error:
            self.citizen_a.request(
                f"/api/reports/{self.report_b_id}/upvote",
                "POST",
                {},
            )
        self.assertEqual(update_error.exception.code, 403)
        update_error.exception.close()

        with self.assertRaises(urllib.error.HTTPError) as csrf_error:
            self.citizen_a.request(
                f"/api/reports/{self.report_a_id}/upvote",
                "POST",
                {},
                include_csrf=False,
            )
        self.assertEqual(csrf_error.exception.code, 403)
        csrf_error.exception.close()

    def test_staff_and_admin_routes_have_role_guards(self):
        for client in (self.citizen_a, self.employee):
            for path in ("/api/users", "/api/audit-logs"):
                with self.assertRaises(urllib.error.HTTPError) as error:
                    client.request(path)
                self.assertEqual(error.exception.code, 403)
                error.exception.close()

        _, users_data = self.admin.json_request("/api/users")
        self.assertTrue(users_data["users"])
        self.assertTrue(all("password_hash" not in user for user in users_data["users"]))

        _, audit_data = self.admin.json_request("/api/audit-logs")
        self.assertTrue(audit_data["logs"])
        for entry in audit_data["logs"]:
            self.assertTrue({"user_id", "role", "action", "timestamp"} <= set(entry))
            self.assertNotIn("coordinates", json.dumps(entry["details"]))
            self.assertNotIn("description", json.dumps(entry["details"]))

    def test_role_assignment_and_staff_pages_are_server_enforced(self):
        with self.assertRaises(urllib.error.HTTPError) as registration_error:
            ApiClient().request(
                "/api/auth/register",
                "POST",
                {
                    "display_name": "Privilege Escalation",
                    "email": f"role-escalation-{uuid.uuid4().hex}@example.test",
                    "password": secrets.token_urlsafe(24),
                    "role": "admin",
                },
                include_csrf=False,
            )
        self.assertEqual(registration_error.exception.code, 403)
        registration_error.exception.close()

        with self.assertRaises(urllib.error.HTTPError) as admin_page_error:
            self.citizen_a.request("/admin.html")
        self.assertEqual(admin_page_error.exception.code, 403)
        admin_page_error.exception.close()

        with self.assertRaises(urllib.error.HTTPError) as warning_page_error:
            self.citizen_a.request("/warnings.html")
        self.assertEqual(warning_page_error.exception.code, 403)
        warning_page_error.exception.close()

        with self.employee.request("/warnings.html") as warning_page:
            self.assertEqual(warning_page.getcode(), 200)

    def test_login_rate_limit_returns_429(self):
        marker = uuid.uuid4().hex
        client = ApiClient()
        last_status = None
        for _ in range(25):
            try:
                client.request(
                    "/api/auth/login",
                    "POST",
                    {"email": f"missing-{marker}@example.test", "password": "incorrect"},
                    include_csrf=False,
                )
                last_status = 200
            except urllib.error.HTTPError as error:
                last_status = error.code
                error.close()
            if last_status == 429:
                break
            self.assertEqual(last_status, 401)
        self.assertEqual(last_status, 429)


if __name__ == "__main__":
    unittest.main()
