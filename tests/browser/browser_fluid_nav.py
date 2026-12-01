"""Check the capsule's rendered motion on first entry and between nav items."""
import unittest

from tests.browser import browser_product_improvements as harness


class FluidNavBrowserTests(unittest.TestCase):
    def test_fluid_motion_only_between_items(self):
        fixture_class = harness.ProductImprovementsBrowserTests
        fixture_class.setUpClass()
        self.addCleanup(fixture_class.tearDownClass)
        fixture = fixture_class('test_settings_cross_tab_updates')
        fixture.setUp()
        self.addCleanup(fixture.tearDown)
        page = fixture.page
        page.emulate_media(reduced_motion='no-preference')
        page.goto(fixture.url, wait_until='networkidle')
        page.locator('.sidebar-collapse').click()
        first, second = page.locator('.nav-button').all()[:2]
        capsule = page.locator('.fluid-nav-capsule')
        page.evaluate('''() => {
          window.capsuleMotion = [];
          document.querySelector('.fluid-nav-capsule').addEventListener('transitionrun', event => {
            if (event.target === event.currentTarget) window.capsuleMotion.push(event.propertyName);
          });
        }''')

        def motion():
            return page.evaluate('''() => new Promise(resolve => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.capsuleMotion.splice(0))));
            })''')

        def assert_aligned(button):
            tip, item = capsule.bounding_box(), button.bounding_box()
            self.assertGreater(tip['x'], item['x'] + item['width'])
            self.assertAlmostEqual(tip['y'] + tip['height'] / 2, item['y'] + item['height'] / 2, delta=1)

        second.hover()
        self.assertFalse({'transform', 'width'}.intersection(motion()), 'First hover must not slide or stretch')
        assert_aligned(second)

        a, b = first.bounding_box(), second.bounding_box()
        page.mouse.move(b['x'] + b['width'] / 2, (a['y'] + a['height'] + b['y']) / 2)
        first.hover()
        self.assertTrue({'transform', 'width'}.issubset(motion()), 'Moving between items must slide and stretch')

        page.mouse.move(500, 100)
        motion()
        second.hover()
        self.assertFalse({'transform', 'width'}.intersection(motion()), 'Re-entry from outside must not slide or stretch')
        assert_aligned(second)
