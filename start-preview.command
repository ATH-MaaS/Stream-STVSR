#!/usr/bin/ruby
# Keep Chrome on a loopback origin so it can load the figures, scripts and video ranges together.
require 'webrick'
require 'net/http'

root = File.realpath(__dir__)
port = 8786
base = "http://127.0.0.1:#{port}"
project = "#{base}/"
open_browser = !ARGV.include?('--no-open')
launch = lambda do
  puts "Stream-STVSR project page: #{project}"
  if open_browser
    system('/usr/bin/open', '-a', 'Google Chrome', project) || system('/usr/bin/open', project)
  end
end
begin
  server = WEBrick::HTTPServer.new(
    BindAddress: '127.0.0.1', Port: port, DocumentRoot: root,
    AccessLog: [], Logger: WEBrick::Log.new($stderr, WEBrick::Log::WARN),
    DocumentRootOptions: { FancyIndexing: false },
    StartCallback: lambda { launch.call; puts 'Keep this window open during playback. Press Control-C to stop.' }
  )
rescue Errno::EADDRINUSE
  http = Net::HTTP.new('127.0.0.1', port, nil)
  http.open_timeout = http.read_timeout = 2
  page = http.get('/') rescue nil
  abort 'Port 8786 is in use by another app.' unless page && page.code == '200' && page.body.include?('assets/main.js') && page.body.include?('<title>Stream-STVSR |')
  launch.call
  exit
end
$stdout.sync = true
%w[INT TERM HUP].each { |sig| trap(sig) { server.shutdown } }
server.start
