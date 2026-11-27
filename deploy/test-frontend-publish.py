#!/usr/bin/env python3
"""Linux/Docker integration checks for first release, rollback and /mobile/ routing."""
import argparse
import concurrent.futures
import http.client
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import unittest
import uuid


parser = argparse.ArgumentParser()
parser.add_argument('--image', default='nginx:1.27-alpine')
parser.add_argument('--publisher', type=Path, default=Path(__file__).with_name('publish-frontend.sh'))
parser.add_argument('--nginx-conf', type=Path, default=Path(__file__).with_name('nginx-mobile.conf'))
args = parser.parse_args()


class FrontendPublishTest(unittest.TestCase):
    def setUp(self):
        if not shutil.which('docker') or not shutil.which('flock'):
            self.skipTest('Linux with Docker, GNU mv and flock is required')
        self.temp = tempfile.TemporaryDirectory(prefix='shoe-mobile-publish-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.root.chmod(0o755)
        self.html = self.root / 'html'
        self.html.mkdir(mode=0o755)
        baseline = self.html / 'releases' / 'baseline'
        baseline.mkdir(parents=True)
        (baseline / 'index.html').write_text('existing PC frontend')
        (self.html / 'current').symlink_to('releases/baseline')
        self.mobile = self.html / 'mobile'
        (self.mobile / 'releases').mkdir(parents=True)
        snippet = args.nginx_conf.read_text()
        config = self.root / 'default.conf'
        config.write_text('''server {
    listen 80;
    root /usr/share/nginx/html/current;
    index index.html;
    location /api/ { default_type application/json; return 200 '{"success":true,"data":{"records":[]}}'; }
''' + snippet + '''
    location / { try_files $uri $uri/ /index.html; }
}
''')
        self.container = 'shoe-mobile-publish-test-' + uuid.uuid4().hex[:10]
        self.addCleanup(lambda: subprocess.run(['docker','rm','-f',self.container], capture_output=True))
        subprocess.run(['docker','run','-d','--name',self.container,'--memory','64m','--cpus','0.5',
                        '-p','127.0.0.1::80','-v',f'{self.html}:/usr/share/nginx/html:ro',
                        '-v',f'{config}:/etc/nginx/conf.d/default.conf:ro',args.image],
                       check=True,capture_output=True,text=True)
        port = subprocess.check_output(['docker','port',self.container,'80/tcp'],text=True).strip()
        self.port = int(port.rsplit(':',1)[1])
        self.url = f'http://127.0.0.1:{self.port}'
        for _ in range(80):
            try:
                if self.get('/')[0] == 200:
                    break
            except OSError:
                pass
            time.sleep(0.1)
        else:
            self.fail('isolated Nginx did not become ready')

    def get(self,path):
        connection = http.client.HTTPConnection('127.0.0.1',self.port,timeout=5)
        try:
            connection.request('GET',path)
            response=connection.getresponse()
            return response.status,response.read().decode(),dict(response.getheaders())
        finally:
            connection.close()

    def dist(self, name, mobile=True):
        path=self.root / ('dist-'+name)
        (path/'assets').mkdir(parents=True)
        (path/'assets'/f'{name}.js').write_text('/* '+name+' */')
        prefix='/mobile/' if mobile else '/'
        (path/'index.html').write_text(f'{name}<script src="{prefix}assets/{name}.js"></script>')
        return path

    def publish(self,dist,release,initial=False,root=None,url=None):
        env=os.environ.copy()
        env.pop('ALLOW_INITIAL_RELEASE',None)
        if initial:
            env['ALLOW_INITIAL_RELEASE']='1'
        return subprocess.run(['bash',str(args.publisher),str(dist),str(root or self.mobile),release,
                               url or self.url+'/mobile/'],env=env,capture_output=True,text=True)

    def check_ok(self,result):
        self.assertEqual(result.returncode,0,result.stdout+result.stderr)

    def test_unpublished_mobile_is_404_and_pc_api_remain_available(self):
        self.assertEqual(self.get('/mobile/')[0],404)
        self.assertEqual(self.get('/mobile/orders/1')[0],404)
        self.assertEqual(self.get('/')[1],'existing PC frontend')
        self.assertTrue(json.loads(self.get('/api/customer-configs')[1])['success'])
        status,_,headers=self.get('/mobile')
        self.assertEqual(status,301)
        self.assertTrue(headers['Location'].endswith('/mobile/'))

    def test_initial_release_is_explicit_and_preserves_subpath_and_spa(self):
        dist=self.dist('first')
        rejected=self.publish(dist,'111111111111-1')
        self.assertNotEqual(rejected.returncode,0)
        self.assertFalse((self.mobile/'current').exists())
        self.check_ok(self.publish(dist,'111111111111-1',initial=True))
        self.assertEqual(self.get('/mobile/')[1],(dist/'index.html').read_text())
        self.assertEqual(self.get('/mobile/index.html')[1],(dist/'index.html').read_text())
        self.assertEqual(self.get('/mobile/orders/123')[1],(dist/'index.html').read_text())
        self.assertEqual(self.get('/mobile/assets/first.js')[1],'/* first */')
        self.assertEqual(self.get('/mobile/assets/missing.js')[0],404)
        self.assertEqual(self.get('/')[1],'existing PC frontend')

    def test_previous_assets_and_two_release_retention(self):
        for index,name in enumerate(['one','two','three'],1):
            self.check_ok(self.publish(self.dist(name),f'{index:012x}-{index}',initial=True))
        self.assertEqual((self.mobile/'current').readlink(),Path('releases/000000000003-3'))
        self.assertEqual((self.mobile/'previous').readlink(),Path('releases/000000000002-2'))
        self.assertEqual(self.get('/mobile/assets/three.js')[0],200)
        self.assertEqual(self.get('/mobile/assets/two.js')[0],200)
        self.assertEqual(self.get('/mobile/assets/one.js')[0],404)
        self.assertEqual(len(list((self.mobile/'releases').iterdir())),2)

    def test_failed_upgrade_restores_both_pointers_and_removes_candidate(self):
        self.check_ok(self.publish(self.dist('one'),'111111111111-1',initial=True))
        self.check_ok(self.publish(self.dist('two'),'222222222222-2'))
        rejected=self.publish(self.dist('bad'),'333333333333-3',url=self.url+'/')
        self.assertNotEqual(rejected.returncode,0)
        self.assertEqual((self.mobile/'current').readlink(),Path('releases/222222222222-2'))
        self.assertEqual((self.mobile/'previous').readlink(),Path('releases/111111111111-1'))
        self.assertFalse((self.mobile/'releases/333333333333-3').exists())
        self.assertIn('two',self.get('/mobile/')[1])

    def test_failed_first_release_can_be_retried(self):
        dist=self.dist('first')
        result=self.publish(dist,'111111111111-1',initial=True,url=self.url+'/')
        self.assertNotEqual(result.returncode,0)
        self.assertFalse((self.mobile/'current').is_symlink())
        self.assertFalse((self.mobile/'previous').is_symlink())
        self.assertEqual(list((self.mobile/'releases').iterdir()),[])
        self.check_ok(self.publish(dist,'111111111111-1',initial=True))

    def test_missing_pointer_does_not_mask_existing_releases(self):
        (self.mobile/'releases/orphan').mkdir()
        result=self.publish(self.dist('new'),'111111111111-1',initial=True)
        self.assertNotEqual(result.returncode,0)
        self.assertFalse((self.mobile/'current').exists())

    def test_pc_release_remains_compatible_and_does_not_replace_mobile(self):
        mobile=self.dist('phone')
        self.check_ok(self.publish(mobile,'111111111111-1',initial=True))
        web=self.dist('pc',mobile=False)
        self.check_ok(self.publish(web,'222222222222-2',root=self.html,url=self.url+'/'))
        self.assertEqual(self.get('/')[1],(web/'index.html').read_text())
        self.assertEqual(self.get('/mobile/')[1],(mobile/'index.html').read_text())

    def test_concurrent_first_releases_are_serialized(self):
        a,b=self.dist('one'),self.dist('two')
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(lambda item:self.publish(*item,initial=True),[(a,'111111111111-1'),(b,'222222222222-2')]))
        for result in results:self.check_ok(result)
        self.assertEqual({str((self.mobile/name).readlink()) for name in ['current','previous']},
                         {'releases/111111111111-1','releases/222222222222-2'})

    def test_symlink_in_dist_is_rejected(self):
        dist=self.dist('bad')
        (dist/'assets/leak').symlink_to('/etc/passwd')
        self.assertNotEqual(self.publish(dist,'111111111111-1',initial=True).returncode,0)
        self.assertFalse((self.mobile/'current').exists())


if __name__=='__main__':
    unittest.main(argv=[__file__],verbosity=2)
