const xmlEntities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

// Decode only at a text boundary. Many legacy attributes are interpolated into
// markup, so decoding the entire tree here would introduce a second parse.
export function decodeXmlText(raw) {
  return String(raw ?? '').replace(/&(amp|lt|gt|quot|apos|#(?:[xX][0-9a-fA-F]+|[0-9]+));/g, (_, ref) => {
    if (ref[0] !== '#') return xmlEntities[ref];
    const n = Number(ref.slice(1).replace(/^[xX]/, '0x'));
    return n === 9 || n === 10 || n === 13 || (n >= 32 && n <= 0xd7ff) ||
      (n >= 0xe000 && n <= 0xfffd) || (n >= 0x10000 && n <= 0x10ffff)
      ? String.fromCodePoint(n) : '\ufffd';
  });
}

/**
 * @typedef tNode
 * @property {string} tagName
 * @property {object} attributes
 * @property {(tNode|string)[]} children
 **/

/**
 * @typedef TParseOptions
 * @property {number} [pos]
 * @property {string[]} [noChildNodes]
 * @property {boolean} [setPos]
 * @property {boolean} [keepComments]
 * @property {boolean} [keepWhitespace]
 * @property {boolean} [simplify]
 * @property {boolean} [diagram]
 */

/**
 * parseXML / html into a DOM Object. with no validation and some failur tolerance
 * @param {string} S your XML to parse
 * @param {TParseOptions} [options]  all other options:
 * @return {(tNode | string)[]}
 */
export function parse(S, options) {
  'txml'
  options = options || {}

  var pos = options.pos || 0
  var keepComments = !!options.keepComments
  var keepWhitespace = !!options.keepWhitespace

  var openBracket = '<'
  var openBracketCC = '<'.charCodeAt(0)
  var closeBracket = '>'
  var closeBracketCC = '>'.charCodeAt(0)
  var minusCC = '-'.charCodeAt(0)
  var slashCC = '/'.charCodeAt(0)
  var exclamationCC = '!'.charCodeAt(0)
  var singleQuoteCC = '\''.charCodeAt(0)
  var doubleQuoteCC = '"'.charCodeAt(0)
  var openCornerBracketCC = '['.charCodeAt(0)
  var closeCornerBracketCC = ']'.charCodeAt(0)


  /**
   * parsing a list of entries
   */
  function parseChildren(tagName) {
    var children = []
    while (S[pos]) {
      if (S.charCodeAt(pos) == openBracketCC) {
        if (S.charCodeAt(pos + 1) === slashCC) {
          var closeStart = pos + 2
          pos = S.indexOf(closeBracket, pos)

          var closeTag = S.substring(closeStart, pos)
          if (closeTag.indexOf(tagName) == -1) {
            var parsedText = S.substring(0, pos).split('\n')
            throw new Error(
              'Unexpected close tag\nLine: ' + (parsedText.length - 1) +
              '\nColumn: ' + (parsedText[parsedText.length - 1].length + 1) +
              '\nChar: ' + S[pos]
            )
          }

          if (pos + 1) pos += 1

          return children
        } else if (S.charCodeAt(pos + 1) === exclamationCC) {
          if (S.charCodeAt(pos + 2) == minusCC) {
            //comment support
            const startCommentPos = pos
            while (pos !== -1 && !(S.charCodeAt(pos) === closeBracketCC && S.charCodeAt(pos - 1) == minusCC && S.charCodeAt(pos - 2) == minusCC && pos != -1)) {
              pos = S.indexOf(closeBracket, pos + 1)
            }
            if (pos === -1) {
              pos = S.length
            }
            if (keepComments) {
              children.push(S.substring(startCommentPos, pos + 1))
            }
          } else if (
            S.charCodeAt(pos + 2) === openCornerBracketCC &&
            S.charCodeAt(pos + 8) === openCornerBracketCC &&
            S.substr(pos + 3, 5).toLowerCase() === 'cdata'
          ) {
            // cdata
            var cdataEndIndex = S.indexOf(']]>', pos)
            if (cdataEndIndex == -1) {
              children.push(S.substr(pos + 9))
              pos = S.length
            } else {
              children.push(S.substring(pos + 9, cdataEndIndex))
              pos = cdataEndIndex + 3
            }
            continue
          } else {
            // doctypesupport
            const startDoctype = pos + 1
            pos += 2
            var encapsuled = false
            while ((S.charCodeAt(pos) !== closeBracketCC || encapsuled === true) && S[pos]) {
              if (S.charCodeAt(pos) === openCornerBracketCC) {
                encapsuled = true
              } else if (encapsuled === true && S.charCodeAt(pos) === closeCornerBracketCC) {
                encapsuled = false
              }
              pos++
            }
            children.push(S.substring(startDoctype, pos))
          }
          pos++
          continue
        }
        var node = parseNode()
        children.push(node)
        if (node.tagName[0] === '?') {
          children.push(...node.children)
          node.children = []
        }
      } else {
        var text = parseText()
        if (keepWhitespace) {
          if (text.length > 0) {
            children.push(text)
          }
        } else {
          var trimmed = text.trim()
          if (trimmed.length > 0) {
            children.push(trimmed)
          }
        }
        pos++
      }
    }
    return children
  }

  /**
   *    returns the text outside of texts until the first '<'
   */
  function parseText() {
    var start = pos
    pos = S.indexOf(openBracket, pos) - 1
    if (pos === -2)
      pos = S.length
    return S.slice(start, pos + 1)
  }

  /**
   *    returns text until the first nonAlphabetic letter
   */
  var nameSpacer = '\r\n\t>/= '

  function parseName() {
    var start = pos
    while (nameSpacer.indexOf(S[pos]) === -1 && S[pos]) {
      pos++
    }
    return S.slice(start, pos)
  }

  /**
   *    is parsing a node, including tagName, Attributes and its children,
   * to parse children it uses the parseChildren again, that makes the parsing recursive
   */
  var NoChildNodes = options.noChildNodes || ['img', 'br', 'input', 'meta', 'link', 'hr']

  function parseNode() {
    pos++
    const tagName = parseName()
    const attributes = {}
    let children = []

    // parsing attributes
    while (S.charCodeAt(pos) !== closeBracketCC && S[pos]) {
      var c = S.charCodeAt(pos)
      if ((c > 64 && c < 91) || (c > 96 && c < 123)) {
        //if('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'.indexOf(S[pos])!==-1 ){
        var name = parseName()
        // search beginning of the string
        var code = S.charCodeAt(pos)
        while (code && code !== singleQuoteCC && code !== doubleQuoteCC && !((code > 64 && code < 91) || (code > 96 && code < 123)) && code !== closeBracketCC) {
          pos++
          code = S.charCodeAt(pos)
        }
        if (code === singleQuoteCC || code === doubleQuoteCC) {
          var value = parseString()
          if (pos === -1) {
            return {
              tagName,
              attributes,
              children
            }
          }
        } else {
          value = null
          pos--
        }
        attributes[name] = value
      }
      pos++
    }
    // optional parsing of children
    if (S.charCodeAt(pos - 1) !== slashCC) {
      if (tagName == 'script') {
        var start = pos + 1
        pos = S.indexOf('</script>', pos)
        children = [S.slice(start, pos)]
        pos += 9
      } else if (tagName == 'style') {
        var start = pos + 1
        pos = S.indexOf('</style>', pos)
        children = [S.slice(start, pos)]
        pos += 8
      } else if (NoChildNodes.indexOf(tagName) === -1) {
        pos++
        children = parseChildren(tagName)
      } else {
        pos++
      }
    } else {
      pos++
    }
    return {
      tagName,
      attributes,
      children
    }
  }

  /**
   *    is parsing a string, that starts with a char and with the same usually  ' or "
   */

  function parseString() {
    var startChar = S[pos]
    var startpos = pos + 1
    pos = S.indexOf(startChar, startpos)
    return S.slice(startpos, pos)
  }

  const out = parseChildren('')
  if (options.simplify) return simplify(out, options.diagram)

  if (options.setPos) {
    out.pos = pos
  }

  return out
}

// Keep the XML order within this part for mixed runs and drawing layers.
export function simplify(children, diagram = false, order = { next: 1 }) {
  const out = {}
  if (!children || !children.length) {
    return {}
  }

  if (children.length === 1 && typeof children[0] == 'string') {
    return children[0]
  }
  // map each object
  children.forEach(function(child) {
    if (typeof child !== 'object') {
      return
    }
    // Adapt diagram element names only. Text runs and attribute values are literal.
    const tag = diagram && child.tagName.startsWith('dsp:') ? 'p:' + child.tagName.slice(4) : child.tagName
    if (!Object.prototype.hasOwnProperty.call(out, tag)) {
      if (tag === '__proto__') return
      out[tag] = []
    }
    const kids = simplify(child.children, diagram, order)
    out[tag].push(kids)
    if (typeof kids !== 'string') {
      if (Object.keys(child.attributes).length) {
        kids.attrs = child.attributes
      }
      if (!kids.attrs) kids.attrs = {}
      kids.attrs.order = order.next++
    }
  })

  for (const i of Object.keys(out)) {
    if (out[i].length == 1) {
      out[i] = out[i][0]
    }
  }

  return out
}
