/*
 * ofd.js - A Javascript class for reading and rendering ofd files
 * <https://github.com/DLTech21/ofd.js>
 *
 * Copyright (c) 2020. DLTech21 All Rights Reserved.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 *  Unless required by applicable law or agreed to in writing, software
 *  distributed under the License is distributed on an "AS IS" BASIS,
 *  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *  See the License for the specific language governing permissions and
 *  limitations under the License.
 *
 * Display-only SES signature parser for File Viewer:
 * extracts seal picture bytes for preview, skips crypto verification
 * so ASN.1/国密校验不会进入预览主路径。
 */

import ASN1 from '../../lapo-asn1js/asn1.js';

// SignedData is not an SES seal. In particular, tax invoices use the GM/T
// ContentInfo OID and draw their visible stamp as an ordinary page resource.
const signedDataOids = new Set(['1.2.840.113549.1.7.2', '1.2.156.10197.6.1.4.2.2']);
const universal = (node, number) => node?.tag?.tagClass === 0 && node.tag.tagNumber === number;
const parseSignedData = function (node) {
    if (!universal(node?.sub?.[0], 6)) return null;
    const oidNode = node.sub[0];
    const start = oidNode.stream.pos + oidNode.header;
    const oid = oidNode.stream.parseOID(start, start + oidNode.length);
    if (!signedDataOids.has(oid)) throw new Error('Unsupported signature ContentInfo type');
    const wrapper = node.sub[1];
    const signed = wrapper?.sub?.[0];
    if (!universal(node, 16) || node.sub.length !== 2 ||
        wrapper?.tag?.tagClass !== 2 || wrapper.tag.tagNumber !== 0 ||
        !wrapper.tag.tagConstructed || wrapper.sub.length !== 1 ||
        !universal(signed, 16) || signed.sub.length < 4 ||
        !universal(signed.sub[0], 2) || !universal(signed.sub[1], 17) ||
        !universal(signed.sub[2], 16) || !universal(signed.sub[2]?.sub?.[0], 6) ||
        !universal(signed.sub.at(-1), 17)) {
        throw new Error('Malformed SignedData structure');
    }
    return {
        type: 'signed-data',
        verificationStatus: 'not-verified',
        verifyRet: null,
        SES_Signature: {
            format: 'signed-data', contentType: oid, displayOnly: true,
            verificationStatus: 'not-verified',
        },
    };
};

const parseStringUTF = function (node) {
    if (!node) return '';
    const start = node.stream.pos + node.header;
    return node.stream.parseStringUTF(start, start + node.length);
};

const parseInteger = function (node) {
    // The only integers used by preview are the version and image dimensions.
    if (!universal(node, 2) || node.length <= 0 || node.length > 4) return undefined;
    const start = node.stream.pos + node.header;
    return node.stream.parseInteger(start, start + node.length);
};

// The preview fields are common to both layouts. Optional date fields differ
// and cannot identify the version, which is encoded directly in TBS_Sign.
const parseSealPicture = function (root) {
    const toSign = root.sub?.[0];
    const info = toSign?.sub?.[1]?.sub?.[0];
    const picture = info?.sub?.[3]?.sub;
    const image = picture?.[1];
    if (!universal(image, 4) || image.tag.tagConstructed || image.length <= 0) return {};

    const version = Number(parseInteger(toSign?.sub?.[0]));
    const type = parseStringUTF(picture[0]).toLowerCase();
    const start = image.stream.pos + image.header;
    // Retain only the picture, not the DER buffer containing certificates.
    const ofdArray = new Uint8Array(image.stream.enc.subarray(start, start + image.length));
    return {
        ofdArray,
        type,
        SES_Signature: {
            realVersion: Number.isSafeInteger(version) && version > 0 ? version : undefined,
            displayOnly: true,
            verificationStatus: 'not-verified',
            pictureType: type,
            pictureWidth: parseInteger(picture[2]),
            pictureHeight: parseInteger(picture[3]),
            sealName: parseStringUTF(info.sub[2]?.sub?.[1]),
        },
        // Displaying an image is not cryptographic signature verification.
        verifyRet: null,
        verificationStatus: 'not-verified',
    };
};

export const parseSesSignature = async function (zip, name, getEntry) {
    const entry = typeof getEntry === 'function' ? getEntry(zip, name) : zip.files[name];
    if (!entry) return {};

    try {
        const root = ASN1.decode(await entry.async('uint8array'), 0);
        return parseSignedData(root) ?? parseSealPicture(root);
    } catch (e) {
        console.warn('[ofd] parseSesSignature failed', name, e);
        return {};
    }
};
