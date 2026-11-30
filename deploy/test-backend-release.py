#!/usr/bin/env python3
"""Exercise release retention with a simulated Docker daemon and Nginx."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location('backend_release', Path(__file__).with_name('release-backend.py'))
backend = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backend)

CURRENT, PREVIOUS, OLD, RUNNING, FOREIGN, RETAGGED, SHARED, BUSY = (digit * 64 for digit in '12345678')


def container(digest, status='exited', project=None):
    return {
        'Id': 'container-' + digest[:12],
        'Name': '/shoe-factory-backend-' + digest[:12],
        'Image': 'sha256:' + digest,
        'State': {'Status': status},
        'Config': {
            'Image': 'shoe-factory-backend:jar-' + digest,
            'Labels': {
                backend.RELEASE_LABEL: digest,
                'com.docker.compose.project': project or 'shoe-backend-' + digest[:12],
                'com.docker.compose.service': 'backend',
            },
        },
    }


class BackendReleaseTest(unittest.TestCase):
    def test_only_removes_older_managed_stopped_containers_and_unused_matching_images(self):
        rows = [container(CURRENT), container(PREVIOUS), container(OLD), container(RUNNING, 'running'),
                container(FOREIGN, project='another-compose-project'), container(RETAGGED), container(SHARED),
                container(BUSY)]
        commands = []

        def docker(*args, **kwargs):
            commands.append(args)
            if args[:2] == ('container', 'ls'):
                if args[-1].startswith('ancestor='):
                    return 'other-container' if args[-1] == 'ancestor=sha256:' + SHARED else ''
                return '\n'.join(row['Id'] for row in rows)
            if args[:2] == ('container', 'inspect'):
                return json.dumps(rows)
            if args[:2] == ('image', 'ls'):
                digest = args[-1].split(':jar-')[-1]
                return 'sha256:' + (CURRENT if digest == RETAGGED else digest)
            return int(args == ('container', 'rm', 'container-' + BUSY[:12]))

        with patch.object(backend, 'docker', side_effect=docker):
            backend.clean_backend_history(CURRENT, PREVIOUS)

        self.assertEqual(commands[0], ('stop', 'shoe-factory-backend-' + PREVIOUS[:12]))
        self.assertEqual([c for c in commands if c[:2] == ('container', 'rm')],
                         [('container', 'rm', 'container-' + d[:12]) for d in (OLD, RETAGGED, SHARED, BUSY)])
        self.assertEqual([c for c in commands if c[:2] == ('image', 'rm')],
                         [('image', 'rm', '--no-prune', 'shoe-factory-backend:jar-' + OLD)])

    def test_skips_deletion_without_a_verified_rollback_container(self):
        with patch.object(backend, 'docker', side_effect=[0, 'container-old', json.dumps([container(OLD)])]) as docker:
            backend.clean_backend_history(CURRENT, PREVIOUS)
        self.assertEqual(docker.call_count, 3)

    def test_keeps_history_when_stopping_previous_backend_fails(self):
        with patch.object(backend, 'docker', return_value=1) as docker:
            backend.clean_backend_history(CURRENT, PREVIOUS)
        docker.assert_called_once_with('stop', 'shoe-factory-backend-' + PREVIOUS[:12], check=False)

    def check_switch(self, health_ok):
        events = []

        def docker(*args, **kwargs):
            if args[:2] == ('ps', '-aq'):
                return ''
            if args[0] == 'inspect':
                return json.dumps({backend.CONFIG_NETWORK: {'IPAddress': '172.18.0.2'},
                                   backend.DATABASE_NETWORK: {'IPAddress': '172.19.0.2'}})
            if args[0] == 'exec':
                return CURRENT + ' /app/app.jar'
            return 0

        def await_check(probe, message, timeout):
            if timeout == 45:
                self.assertIn(CURRENT, proxy.read_text())
                events.append('verify the new upstream')
                if not health_ok:
                    raise RuntimeError(message)

        with tempfile.TemporaryDirectory() as directory:
            stage = Path(directory)
            proxy = stage / 'upstream.conf'
            old_config = f'# jar-sha256 {PREVIOUS}\n'
            proxy.write_text(old_config)
            (stage / 'app.jar').touch()
            with patch.object(backend, 'PROXY', proxy), patch.object(backend, 'docker', side_effect=docker), \
                    patch.object(backend, 'reload_proxy'), patch.object(backend, 'await_check', side_effect=await_check), \
                    patch.object(backend, 'clean_backend_history', side_effect=lambda *_: events.append('clean history')) as clean:
                if health_ok:
                    backend.release(stage, CURRENT)
                    clean.assert_called_once_with(CURRENT, PREVIOUS)
                    self.assertIn(CURRENT, proxy.read_text())
                    self.assertEqual(events, ['verify the new upstream', 'clean history'])
                else:
                    with self.assertRaisesRegex(RuntimeError, 'Nginx did not serve'):
                        backend.release(stage, CURRENT)
                    clean.assert_not_called()
                    self.assertEqual(proxy.read_text(), old_config)

    def test_cleans_history_only_after_new_backend_is_serving(self):
        self.check_switch(health_ok=True)

    def test_failed_switch_restores_proxy_and_leaves_history(self):
        self.check_switch(health_ok=False)


if __name__ == '__main__':
    unittest.main()
