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


if __name__ == "__main__":
    unittest.main()
