"""python -m unittest discover -s infra"""
import re
import unittest

import deploy


class ViewerAddresses(unittest.TestCase):
    def test_every_address_the_viewer_reads_is_set(self):
        source = (deploy.ROOT / "image-viewer/src/index.tsx").read_text(encoding="utf-8")
        services = [*deploy.SERVICES, "keycloak"]
        env = deploy.viewer_env({name: f"https://{name}.test" for name in services})
        self.assertEqual(set(re.findall(r"VITE_\w+", source)), set(env))


class Slides(unittest.TestCase):
    def test_every_slide_is_in_the_repo(self):
        for folder, pattern, found_by in deploy.slide_uploads():
            data = deploy.ROOT / "tiler" / "data"
            self.assertTrue((data / found_by).is_file(), found_by)
            self.assertTrue(any((data / folder).glob(pattern)), folder)


class Live(unittest.TestCase):
    def app(self, image, latest="a--2", ready="a--2"):
        return {"properties": {"latestRevisionName": latest, "latestReadyRevisionName": ready,
                               "template": {"containers": [{"image": image}]}}}

    def test_a_service_is_live_once_its_new_revision_is_ready(self):
        self.assertEqual(deploy.not_live([self.app("a:2"), self.app("keycloak:1")], ["a:2"]), [])

    def test_a_revision_that_has_not_started_is_not_live(self):
        self.assertEqual(deploy.not_live([self.app("a:2", ready="a--1")], ["a:2"]), ["a:2"])

    def test_a_service_still_on_the_old_image_or_missing_is_not_live(self):
        self.assertEqual(deploy.not_live([self.app("a:1")], ["b:2", "a:2"]), ["a:2", "b:2"])

    def test_a_new_build_of_the_viewer_has_different_files(self):
        page = '<script src="/assets/index-{}.js"></script><link href="/assets/index-x.css">'
        self.assertEqual(deploy.built_files(page.format("a")), {"/assets/index-a.js", "/assets/index-x.css"})
        self.assertNotEqual(deploy.built_files(page.format("a")), deploy.built_files(page.format("b")))


if __name__ == "__main__":
    unittest.main()
